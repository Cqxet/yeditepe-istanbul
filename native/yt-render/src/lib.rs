pub mod cars;

use anyhow::Result;
use bytemuck::{Pod, Zeroable};
use cars::{CarInstance, CarVertex, GpuCarModel};
use eo_look::LookFrame;
use glam::{Mat4, Vec3, Vec4};
use std::collections::HashMap;
use std::path::Path;
use wgpu::util::DeviceExt;
use yt_world::transit::{TRANSIT_MESH_KINDS, TransitInstance, build_transit_mesh};
use yt_world::{BuiltTile, FacadeVertex, FarBlockInstance, WorldVertex};

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
struct TransitGpuInst {
    m0: [f32; 4],
    m1: [f32; 4],
    m2: [f32; 4],
    m3: [f32; 4],
}

struct GpuTransitMesh {
    vbuf: wgpu::Buffer,
    ibuf: wgpu::Buffer,
    index_count: u32,
    inst_buf: wgpu::Buffer,
    inst_cap: usize,
}

const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
const DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;
const SHADOW_SIZE: u32 = 2048;
const BLOOM_MIPS: usize = 5;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Quality {
    High,
    Medium,
    Low,
}

impl Quality {
    pub fn label(self) -> &'static str {
        match self {
            Quality::High => "Yuksek",
            Quality::Medium => "Orta",
            Quality::Low => "Dusuk",
        }
    }

    pub fn tile_radius(self) -> i32 {
        match self {
            Quality::High | Quality::Medium => 2,
            Quality::Low => 1,
        }
    }

    pub fn far_density(self) -> f32 {
        match self {
            Quality::High => 1.0,
            Quality::Medium => 0.55,
            Quality::Low => 0.30,
        }
    }

    pub fn shadows_enabled(self) -> bool {
        !matches!(self, Quality::Low)
    }

    pub fn ao_enabled(self) -> bool {
        !matches!(self, Quality::Low)
    }

    pub fn ssr_enabled(self) -> bool {
        matches!(self, Quality::High)
    }

    pub fn bloom_enabled(self) -> bool {
        !matches!(self, Quality::Low)
    }

    pub fn fxaa_enabled(self) -> bool {
        !matches!(self, Quality::Low)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct RenderOptions {
    pub shadows: bool,
    pub ao: bool,
    pub ssr: bool,
    pub bloom: bool,
    pub fxaa: bool,
    pub tile_radius: i32,
    pub far_density: f32,
}

impl RenderOptions {
    pub fn from_quality(q: Quality) -> Self {
        Self {
            shadows: q.shadows_enabled(),
            ao: q.ao_enabled(),
            ssr: q.ssr_enabled(),
            bloom: q.bloom_enabled(),
            fxaa: q.fxaa_enabled(),
            tile_radius: q.tile_radius(),
            far_density: q.far_density(),
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct TodInfo {
    pub name: &'static str,
    pub hour: f64,
    pub night: f32,
    pub wet: f32,
    pub cloud_cover: f32,
    pub fog_density: f32,
    pub fog_height: f32,
    pub exposure_mul: f32,
    pub bloom_strength: f32,
}

pub const TOD_PRESETS: [TodInfo; 6] = [
    TodInfo { name: "Gun Batimi", hour: 18.6, night: 0.30, wet: 0.0, cloud_cover: 0.54, fog_density: 0.00008, fog_height: 320.0, exposure_mul: 1.05, bloom_strength: 0.14 },
    TodInfo { name: "Gunduz",     hour: 13.5, night: 0.00, wet: 0.0, cloud_cover: 0.40, fog_density: 0.000055, fog_height: 400.0, exposure_mul: 0.96, bloom_strength: 0.08 },
    TodInfo { name: "Bogaz Sisi", hour: 10.0, night: 0.00, wet: 0.18, cloud_cover: 0.72, fog_density: 0.00024, fog_height: 200.0, exposure_mul: 1.00, bloom_strength: 0.10 },
    TodInfo { name: "Altin Saat", hour: 17.5, night: 0.10, wet: 0.0, cloud_cover: 0.48, fog_density: 0.000075, fog_height: 300.0, exposure_mul: 1.04, bloom_strength: 0.13 },
    TodInfo { name: "Yagmur",     hour: 14.5, night: 0.12, wet: 0.85, cloud_cover: 0.86, fog_density: 0.00018, fog_height: 240.0, exposure_mul: 1.08, bloom_strength: 0.11 },
    TodInfo { name: "Gece",       hour: 22.5, night: 1.00, wet: 0.05, cloud_cover: 0.25, fog_density: 0.00009, fog_height: 280.0, exposure_mul: 2.35, bloom_strength: 0.26 },
];

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub pos: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub fov_y_deg: f32,
    pub near: f32,
    pub far: f32,
}

impl Camera {
    pub fn forward(&self) -> Vec3 {
        let cp = self.pitch.cos();
        Vec3::new(self.yaw.sin() * cp, self.pitch.sin(), self.yaw.cos() * cp).normalize()
    }

    pub fn right(&self) -> Vec3 {
        self.forward().cross(Vec3::Y).normalize_or(Vec3::X)
    }

    pub fn view_matrix(&self) -> Mat4 {
        Mat4::look_to_rh(self.pos, self.forward(), Vec3::Y)
    }

    pub fn proj_matrix(&self, aspect: f32) -> Mat4 {
        Mat4::perspective_rh(self.fov_y_deg.to_radians(), aspect.max(0.1), self.near, self.far)
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct FrameStats {
    pub draw_calls: u32,
    pub triangles: u64,
    pub visible_tiles: u32,
    pub loaded_tiles: u32,
    pub car_instances: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
struct FrameUniforms {
    view_proj: [[f32; 4]; 4],
    inv_view_proj: [[f32; 4]; 4],
    view: [[f32; 4]; 4],
    proj: [[f32; 4]; 4],
    inv_proj: [[f32; 4]; 4],
    inv_view: [[f32; 4]; 4],
    sun_vp: [[f32; 4]; 4],
    cam_pos: [f32; 4],
    sun_dir: [f32; 4],
    sun_col: [f32; 4],
    sky_col: [f32; 4],
    ground_col: [f32; 4],
    fog_col: [f32; 4],
    tile_range: [f32; 4],
    post_params: [f32; 4],
    disc_col: [f32; 4],
    res_flags: [f32; 4],
    bloom_flags: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct FarBoxVert {
    pos: [f32; 3],
    normal: [f32; 3],
}

struct GpuTile {
    bounds_min: Vec3,
    bounds_max: Vec3,
    world_vbuf: Option<wgpu::Buffer>,
    world_ibuf: Option<wgpu::Buffer>,
    world_icount: u32,
    facade_vbuf: Option<wgpu::Buffer>,
    facade_ibuf: Option<wgpu::Buffer>,
    facade_icount: u32,
    cars: Vec<yt_world::CarSpawn>,
}

struct GpuFarSector {
    sx: i32,
    sz: i32,
    inst_buf: wgpu::Buffer,
    count: u32,
}

struct PostTargets {
    _hdr_tex: wgpu::Texture,
    hdr_view: wgpu::TextureView,
    _depth_tex: wgpu::Texture,
    depth_view: wgpu::TextureView,
    _comp_tex: wgpu::Texture,
    comp_view: wgpu::TextureView,
    _ao1_tex: wgpu::Texture,
    ao1_view: wgpu::TextureView,
    _ao2_tex: wgpu::Texture,
    ao2_view: wgpu::TextureView,
    _bloom_down_tex: Vec<wgpu::Texture>,
    bloom_down_views: Vec<wgpu::TextureView>,
    _bloom_up_tex: Vec<wgpu::Texture>,
    bloom_up_views: Vec<wgpu::TextureView>,

    gtao_bg: wgpu::BindGroup,
    ao_blur_h_bg: wgpu::BindGroup,
    ao_blur_v_bg: wgpu::BindGroup,
    comp_bg: wgpu::BindGroup,
    bloom_down_bgs: Vec<wgpu::BindGroup>,
    bloom_up_bgs: Vec<wgpu::BindGroup>,
    finish_bloom_bg: wgpu::BindGroup,
    finish_plain_bg: wgpu::BindGroup,
}

struct Frustum {
    planes: [Vec4; 6],
}

impl Frustum {
    fn from_vp(m: Mat4) -> Self {
        let r0 = m.row(0);
        let r1 = m.row(1);
        let r2 = m.row(2);
        let r3 = m.row(3);
        let norm = |v: Vec4| {
            let l = v.truncate().length().max(1e-6);
            v / l
        };
        Self {
            planes: [
                norm(r3 + r0),
                norm(r3 - r0),
                norm(r3 + r1),
                norm(r3 - r1),
                norm(r2),
                norm(r3 - r2),
            ],
        }
    }

    fn intersects_aabb(&self, min: Vec3, max: Vec3) -> bool {
        for p in &self.planes {
            let px = if p.x >= 0.0 { max.x } else { min.x };
            let py = if p.y >= 0.0 { max.y } else { min.y };
            let pz = if p.z >= 0.0 { max.z } else { min.z };
            if p.x * px + p.y * py + p.z * pz + p.w < 0.0 {
                return false;
            }
        }
        true
    }
}

fn f32_to_f16(val: f32) -> u16 {
    let bits = val.to_bits();
    let sign = ((bits >> 16) & 0x8000) as u16;
    let exp = ((bits >> 23) & 0xff) as i32 - 127 + 15;
    let frac = (bits >> 13) & 0x03ff;
    if exp <= 0 {
        sign
    } else if exp >= 31 {
        sign | 0x7bff
    } else {
        sign | ((exp as u16) << 10) | (frac as u16)
    }
}

fn unit_far_box() -> (Vec<FarBoxVert>, Vec<u32>) {
    let faces: [([f32; 3], [[f32; 3]; 4]); 5] = [
        ([0.0, 1.0, 0.0], [[-1.0, 1.0, -1.0], [-1.0, 1.0, 1.0], [1.0, 1.0, 1.0], [1.0, 1.0, -1.0]]),
        ([0.0, 0.0, 1.0], [[-1.0, 0.0, 1.0], [1.0, 0.0, 1.0], [1.0, 1.0, 1.0], [-1.0, 1.0, 1.0]]),
        ([0.0, 0.0, -1.0], [[1.0, 0.0, -1.0], [-1.0, 0.0, -1.0], [-1.0, 1.0, -1.0], [1.0, 1.0, -1.0]]),
        ([1.0, 0.0, 0.0], [[1.0, 0.0, 1.0], [1.0, 0.0, -1.0], [1.0, 1.0, -1.0], [1.0, 1.0, 1.0]]),
        ([-1.0, 0.0, 0.0], [[-1.0, 0.0, -1.0], [-1.0, 0.0, 1.0], [-1.0, 1.0, 1.0], [-1.0, 1.0, -1.0]]),
    ];
    let mut v = Vec::with_capacity(20);
    let mut i = Vec::with_capacity(30);
    for (n, q) in faces {
        let b = v.len() as u32;
        for p in q {
            v.push(FarBoxVert { pos: p, normal: n });
        }
        i.extend_from_slice(&[b, b + 1, b + 2, b, b + 2, b + 3]);
    }
    (v, i)
}

fn mk_hdr_rt(device: &wgpu::Device, w: u32, h: u32, label: &str) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width: w.max(1), height: h.max(1), depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: HDR_FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

fn mk_pass_bg(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    a: &wgpu::TextureView,
    b: &wgpu::TextureView,
    depth: &wgpu::TextureView,
    params: [f32; 4],
    label: &str,
) -> wgpu::BindGroup {
    let pbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(label),
        contents: bytemuck::bytes_of(&params),
        usage: wgpu::BufferUsages::UNIFORM,
    });
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(label),
        layout,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(a) },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(b) },
            wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(depth) },
            wgpu::BindGroupEntry { binding: 3, resource: pbuf.as_entire_binding() },
        ],
    })
}

pub struct Renderer {
    pub width: u32,
    pub height: u32,
    pub quality: Quality,
    pub options: RenderOptions,
    pub tod_idx: usize,
    pub adapter_name: String,
    surface_format: wgpu::TextureFormat,

    uniform_buf: wgpu::Buffer,
    frame_bg: wgpu::BindGroup,
    shadow_bg: wgpu::BindGroup,
    post_frame_bg: wgpu::BindGroup,
    sky_tex: wgpu::Texture,
    shadow_view: wgpu::TextureView,
    tile_mask_tex: wgpu::Texture,
    tile_mask_data: Vec<u8>,
    tile_range: [i32; 4],
    mask_w: u32,
    mask_h: u32,
    mask_dirty: bool,
    black_view: wgpu::TextureView,

    post_pass_bgl: wgpu::BindGroupLayout,
    pt: PostTargets,

    shadow_world_pipe: wgpu::RenderPipeline,
    shadow_facade_pipe: wgpu::RenderPipeline,
    sky_pipe: wgpu::RenderPipeline,
    world_pipe: wgpu::RenderPipeline,
    facade_pipe: wgpu::RenderPipeline,
    far_terrain_pipe: wgpu::RenderPipeline,
    far_block_pipe: wgpu::RenderPipeline,
    water_pipe: wgpu::RenderPipeline,
    car_pipe: wgpu::RenderPipeline,
    transit_pipe: wgpu::RenderPipeline,

    gtao_pipe: wgpu::RenderPipeline,
    ao_blur_pipe: wgpu::RenderPipeline,
    comp_pipe: wgpu::RenderPipeline,
    bloom_down_pipe: wgpu::RenderPipeline,
    bloom_up_pipe: wgpu::RenderPipeline,
    finish_pipe: wgpu::RenderPipeline,

    tiles: HashMap<(i32, i32), GpuTile>,
    far_terrain: Option<(wgpu::Buffer, wgpu::Buffer, u32)>,
    landmarks: Option<(wgpu::Buffer, wgpu::Buffer, u32)>,
    far_box_vbuf: wgpu::Buffer,
    far_box_ibuf: wgpu::Buffer,
    far_box_icount: u32,
    far_sectors: HashMap<(i32, i32), GpuFarSector>,

    car_models: Vec<GpuCarModel>,
    car_inst_bufs: Vec<wgpu::Buffer>,
    car_inst_caps: Vec<usize>,
    transit_meshes: HashMap<u8, GpuTransitMesh>,
    look: LookFrame,
}

impl Renderer {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        surface_format: wgpu::TextureFormat,
        width: u32,
        height: u32,
        tile_range: [i32; 4],
        models_hq_dir: &Path,
        adapter_name: String,
    ) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("yt-shaders"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders.wgsl").into()),
        });
        let post_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("yt-post"),
            source: wgpu::ShaderSource::Wgsl(include_str!("post.wgsl").into()),
        });

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("frame-uniforms"),
            size: std::mem::size_of::<FrameUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let sky_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("eo-look-sky"),
            size: wgpu::Extent3d { width: 256, height: 128, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: HDR_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let sky_view = sky_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let black_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("black-1x1"),
            size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: HDR_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let zero_px = [0u16; 4];
        queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &black_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            bytemuck::cast_slice(&zero_px),
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(8), rows_per_image: Some(1) },
            wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
        );
        let black_view = black_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let s_lin = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("s-lin"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let shadow_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sun-shadow"),
            size: wgpu::Extent3d { width: SHADOW_SIZE, height: SHADOW_SIZE, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: DEPTH_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let shadow_view = shadow_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let s_shadow = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("s-shadow"),
            compare: Some(wgpu::CompareFunction::LessEqual),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let mask_w = (tile_range[1] - tile_range[0] + 1).max(1) as u32;
        let mask_h = (tile_range[3] - tile_range[2] + 1).max(1) as u32;
        let tile_mask_data = vec![0u8; (mask_w * mask_h) as usize];
        let tile_mask_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("tile-mask"),
            size: wgpu::Extent3d { width: mask_w, height: mask_h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::R8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let tile_mask_view = tile_mask_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let frame_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("frame-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Depth, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Comparison),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                    count: None,
                },
            ],
        });
        let frame_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("frame-bg"),
            layout: &frame_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&sky_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&s_lin) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&shadow_view) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&s_shadow) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&tile_mask_view) },
            ],
        });

        let shadow_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("shadow-bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                count: None,
            }],
        });
        let shadow_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("shadow-bg"),
            layout: &shadow_bgl,
            entries: &[wgpu::BindGroupEntry { binding: 0, resource: uniform_buf.as_entire_binding() }],
        });

        let post_frame_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("post-frame-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let post_frame_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("post-frame-bg"),
            layout: &post_frame_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&sky_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&s_lin) },
            ],
        });

        let post_pass_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("post-pass-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Depth, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                    count: None,
                },
            ],
        });

        let car_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("car-bgl"),
            entries: &[0, 1, 2].map(|b| wgpu::BindGroupLayoutEntry {
                binding: b,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                count: None,
            }),
        });

        let shadow_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("shadow-pl"), bind_group_layouts: &[&shadow_bgl], push_constant_ranges: &[] });
        let base_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("base-pl"), bind_group_layouts: &[&frame_bgl], push_constant_ranges: &[] });
        let car_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("car-pl"), bind_group_layouts: &[&frame_bgl, &car_bgl], push_constant_ranges: &[] });
        let post_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("post-pl"), bind_group_layouts: &[&post_frame_bgl, &post_pass_bgl], push_constant_ranges: &[] });

        let world_vbl = wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<WorldVertex>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &[
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 0, shader_location: 0 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 12, shader_location: 1 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x2, offset: 24, shader_location: 2 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 32, shader_location: 3 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Uint32, offset: 44, shader_location: 4 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32, offset: 48, shader_location: 5 },
            ],
        };

        let facade_vbl = wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<FacadeVertex>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &[
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 0, shader_location: 0 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 12, shader_location: 1 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x2, offset: 24, shader_location: 2 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 32, shader_location: 3 },
                wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 44, shader_location: 4 },
            ],
        };

        let depth_state = Some(wgpu::DepthStencilState {
            format: DEPTH_FORMAT,
            depth_write_enabled: true,
            depth_compare: wgpu::CompareFunction::LessEqual,
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        });
        let hdr_target = [Some(wgpu::ColorTargetState { format: HDR_FORMAT, blend: None, write_mask: wgpu::ColorWrites::ALL })];

        let shadow_world_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow-world"),
            layout: Some(&shadow_pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_shadow_world"), buffers: &[world_vbl.clone()], compilation_options: Default::default() },
            fragment: None,
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: Some(wgpu::DepthStencilState { format: DEPTH_FORMAT, depth_write_enabled: true, depth_compare: wgpu::CompareFunction::LessEqual, stencil: Default::default(), bias: wgpu::DepthBiasState { constant: 2, slope_scale: 1.5, clamp: 0.0 } }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let shadow_facade_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow-facade"),
            layout: Some(&shadow_pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_shadow_facade"), buffers: &[facade_vbl.clone()], compilation_options: Default::default() },
            fragment: None,
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: Some(wgpu::DepthStencilState { format: DEPTH_FORMAT, depth_write_enabled: true, depth_compare: wgpu::CompareFunction::LessEqual, stencil: Default::default(), bias: wgpu::DepthBiasState { constant: 2, slope_scale: 1.5, clamp: 0.0 } }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let sky_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sky-pipe"),
            layout: Some(&base_pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_sky"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_sky"), targets: &hdr_target, compilation_options: Default::default() }),
            primitive: Default::default(),
            depth_stencil: Some(wgpu::DepthStencilState { format: DEPTH_FORMAT, depth_write_enabled: false, depth_compare: wgpu::CompareFunction::LessEqual, stencil: Default::default(), bias: Default::default() }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let world_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("world-pipe"),
            layout: Some(&base_pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_world"), buffers: &[world_vbl.clone()], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_world"), targets: &hdr_target, compilation_options: Default::default() }),
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let facade_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("facade-pipe"),
            layout: Some(&base_pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_facade"), buffers: &[facade_vbl], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_facade"), targets: &hdr_target, compilation_options: Default::default() }),
            primitive: wgpu::PrimitiveState { cull_mode: Some(wgpu::Face::Back), ..Default::default() },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let far_terrain_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("far-terrain-pipe"),
            layout: Some(&base_pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_world"), buffers: &[world_vbl.clone()], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_far_terrain"), targets: &hdr_target, compilation_options: Default::default() }),
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let transit_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("transit-pipe"),
            layout: Some(&base_pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_transit"),
                buffers: &[
                    world_vbl,
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<TransitGpuInst>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &[
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 0, shader_location: 6 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 16, shader_location: 7 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 32, shader_location: 8 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 48, shader_location: 9 },
                        ],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_world"), targets: &hdr_target, compilation_options: Default::default() }),
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let far_block_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("far-block-pipe"),
            layout: Some(&base_pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_far_block"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<FarBoxVert>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &[
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 0, shader_location: 0 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 12, shader_location: 1 },
                        ],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<FarBlockInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &[
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 0, shader_location: 2 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 16, shader_location: 3 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 32, shader_location: 4 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 48, shader_location: 5 },
                        ],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_far_block"), targets: &hdr_target, compilation_options: Default::default() }),
            primitive: wgpu::PrimitiveState { cull_mode: Some(wgpu::Face::Back), ..Default::default() },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let water_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("water-pipe"),
            layout: Some(&base_pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_water"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_water"), targets: &hdr_target, compilation_options: Default::default() }),
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let car_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("car-pipe"),
            layout: Some(&car_pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_car"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<CarVertex>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &[
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 0, shader_location: 0 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 12, shader_location: 1 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x2, offset: 24, shader_location: 2 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Uint32, offset: 32, shader_location: 3 },
                        ],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<CarInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &[
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 0, shader_location: 4 },
                            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x4, offset: 16, shader_location: 5 },
                        ],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_car"), targets: &hdr_target, compilation_options: Default::default() }),
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: depth_state,
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let mk_post_pipe = |entry: &str, format: wgpu::TextureFormat| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(entry),
                layout: Some(&post_pl),
                vertex: wgpu::VertexState { module: &post_shader, entry_point: Some("vs_quad"), buffers: &[], compilation_options: Default::default() },
                fragment: Some(wgpu::FragmentState {
                    module: &post_shader,
                    entry_point: Some(entry),
                    targets: &[Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::ALL })],
                    compilation_options: Default::default(),
                }),
                primitive: Default::default(),
                depth_stencil: None,
                multisample: Default::default(),
                multiview: None,
                cache: None,
            })
        };

        let gtao_pipe = mk_post_pipe("fs_gtao", HDR_FORMAT);
        let ao_blur_pipe = mk_post_pipe("fs_ao_blur", HDR_FORMAT);
        let comp_pipe = mk_post_pipe("fs_composite", HDR_FORMAT);
        let bloom_down_pipe = mk_post_pipe("fs_bloom_down", HDR_FORMAT);
        let bloom_up_pipe = mk_post_pipe("fs_bloom_up", HDR_FORMAT);
        let finish_pipe = mk_post_pipe("fs_finish", surface_format);

        let pt = Self::create_post_targets(device, &post_pass_bgl, &black_view, width.max(1), height.max(1));

        let (fb_verts, fb_idx) = unit_far_box();
        let far_box_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("far-box-v"),
            contents: bytemuck::cast_slice(&fb_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let far_box_ibuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("far-box-i"),
            contents: bytemuck::cast_slice(&fb_idx),
            usage: wgpu::BufferUsages::INDEX,
        });

        let car_models = cars::load_hq_cars(device, queue, &car_bgl, models_hq_dir);
        println!("Loaded {} HQ PBR GLB car models from {:?}", car_models.len(), models_hq_dir);
        let car_inst_bufs = (0..car_models.len())
            .map(|_| {
                device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("car-inst"),
                    size: (64 * std::mem::size_of::<CarInstance>()) as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                })
            })
            .collect();
        let car_inst_caps = vec![64; car_models.len()];

        let mut transit_meshes = HashMap::with_capacity(TRANSIT_MESH_KINDS.len());
        for &kind in &TRANSIT_MESH_KINDS {
            let (tv, ti) = build_transit_mesh(kind);
            if ti.is_empty() {
                continue;
            }
            let vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("transit-v"),
                contents: bytemuck::cast_slice(&tv),
                usage: wgpu::BufferUsages::VERTEX,
            });
            let ibuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("transit-i"),
                contents: bytemuck::cast_slice(&ti),
                usage: wgpu::BufferUsages::INDEX,
            });
            let init_cap = 32usize;
            let inst_buf = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("transit-inst"),
                size: (init_cap * std::mem::size_of::<TransitGpuInst>()) as u64,
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            transit_meshes.insert(
                kind,
                GpuTransitMesh {
                    vbuf,
                    ibuf,
                    index_count: ti.len() as u32,
                    inst_buf,
                    inst_cap: init_cap,
                },
            );
        }

        let look = LookFrame::new(TOD_PRESETS[0].hour);

        let mut r = Self {
            width: width.max(1),
            height: height.max(1),
            quality: Quality::High,
            options: RenderOptions::from_quality(Quality::High),
            tod_idx: 0,
            adapter_name,
            surface_format,
            uniform_buf,
            frame_bg,
            shadow_bg,
            post_frame_bg,
            sky_tex,
            shadow_view,
            tile_mask_tex,
            tile_mask_data,
            tile_range,
            mask_w,
            mask_h,
            mask_dirty: true,
            black_view,
            post_pass_bgl,
            pt,
            shadow_world_pipe,
            shadow_facade_pipe,
            sky_pipe,
            world_pipe,
            facade_pipe,
            far_terrain_pipe,
            far_block_pipe,
            water_pipe,
            car_pipe,
            transit_pipe,
            gtao_pipe,
            ao_blur_pipe,
            comp_pipe,
            bloom_down_pipe,
            bloom_up_pipe,
            finish_pipe,
            tiles: HashMap::new(),
            far_terrain: None,
            landmarks: None,
            far_box_vbuf,
            far_box_ibuf,
            far_box_icount: fb_idx.len() as u32,
            far_sectors: HashMap::new(),
            car_models,
            car_inst_bufs,
            car_inst_caps,
            transit_meshes,
            look,
        };
        r.set_tod(queue, 0);
        r
    }

    fn create_post_targets(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        black_view: &wgpu::TextureView,
        w: u32,
        h: u32,
    ) -> PostTargets {
        let (_hdr_tex, hdr_view) = mk_hdr_rt(device, w, h, "hdr-rt");
        let _depth_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("depth-rt"),
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: DEPTH_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let depth_view = _depth_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let (_comp_tex, comp_view) = mk_hdr_rt(device, w, h, "comp-rt");

        let hw = (w / 2).max(1);
        let hh = (h / 2).max(1);
        let (_ao1_tex, ao1_view) = mk_hdr_rt(device, hw, hh, "ao1-rt");
        let (_ao2_tex, ao2_view) = mk_hdr_rt(device, hw, hh, "ao2-rt");

        let mut _bloom_down_tex = Vec::with_capacity(BLOOM_MIPS);
        let mut bloom_down_views = Vec::with_capacity(BLOOM_MIPS);
        let mut _bloom_up_tex = Vec::with_capacity(BLOOM_MIPS);
        let mut bloom_up_views = Vec::with_capacity(BLOOM_MIPS);
        let mut dims = Vec::with_capacity(BLOOM_MIPS);
        let (mut bw, mut bh) = (hw, hh);
        for i in 0..BLOOM_MIPS {
            let (dt, dv) = mk_hdr_rt(device, bw, bh, &format!("bloom-d{}", i));
            let (ut, uv) = mk_hdr_rt(device, bw, bh, &format!("bloom-u{}", i));
            _bloom_down_tex.push(dt);
            bloom_down_views.push(dv);
            _bloom_up_tex.push(ut);
            bloom_up_views.push(uv);
            dims.push((bw, bh));
            bw = (bw / 2).max(1);
            bh = (bh / 2).max(1);
        }

        let gtao_bg = mk_pass_bg(device, bgl, &hdr_view, black_view, &depth_view, [0.0; 4], "gtao-bg");
        let ao_blur_h_bg = mk_pass_bg(device, bgl, &ao1_view, black_view, &depth_view, [1.0 / hw as f32, 0.0, 0.0, 0.0], "ao-bh");
        let ao_blur_v_bg = mk_pass_bg(device, bgl, &ao2_view, black_view, &depth_view, [0.0, 1.0 / hh as f32, 0.0, 0.0], "ao-bv");
        let comp_bg = mk_pass_bg(device, bgl, &hdr_view, &ao1_view, &depth_view, [0.0; 4], "comp-bg");

        let mut bloom_down_bgs = Vec::with_capacity(BLOOM_MIPS);
        for i in 0..BLOOM_MIPS {
            let (src, sw, sh, first) = if i == 0 {
                (&comp_view, w, h, 1.0)
            } else {
                (&bloom_down_views[i - 1], dims[i - 1].0, dims[i - 1].1, 0.0)
            };
            bloom_down_bgs.push(mk_pass_bg(
                device,
                bgl,
                src,
                black_view,
                &depth_view,
                [1.0 / sw as f32, 1.0 / sh as f32, first, 0.0],
                &format!("bd-bg{}", i),
            ));
        }

        // Upsample chain: index 0..BLOOM_MIPS-1 where step k writes to bloom_up_views[BLOOM_MIPS - 2 - k]
        let mut bloom_up_bgs = Vec::with_capacity(BLOOM_MIPS - 1);
        for i in (0..BLOOM_MIPS - 1).rev() {
            let src = if i == BLOOM_MIPS - 2 {
                &bloom_down_views[BLOOM_MIPS - 1]
            } else {
                &bloom_up_views[i + 1]
            };
            let (sw, sh) = dims[i + 1];
            bloom_up_bgs.push(mk_pass_bg(
                device,
                bgl,
                src,
                &bloom_down_views[i],
                &depth_view,
                [1.0 / sw as f32, 1.0 / sh as f32, 0.0, 0.0],
                &format!("bu-bg{}", i),
            ));
        }

        let finish_bloom_bg = mk_pass_bg(device, bgl, &comp_view, &bloom_up_views[0], &depth_view, [0.0; 4], "fin-bl");
        let finish_plain_bg = mk_pass_bg(device, bgl, &comp_view, black_view, &depth_view, [0.0; 4], "fin-pl");

        PostTargets {
            _hdr_tex,
            hdr_view,
            _depth_tex,
            depth_view,
            _comp_tex,
            comp_view,
            _ao1_tex,
            ao1_view,
            _ao2_tex,
            ao2_view,
            _bloom_down_tex,
            bloom_down_views,
            _bloom_up_tex,
            bloom_up_views,
            gtao_bg,
            ao_blur_h_bg,
            ao_blur_v_bg,
            comp_bg,
            bloom_down_bgs,
            bloom_up_bgs,
            finish_bloom_bg,
            finish_plain_bg,
        }
    }

    pub fn set_quality(&mut self, q: Quality) {
        self.quality = q;
        self.options = RenderOptions::from_quality(q);
    }

    pub fn resize(&mut self, device: &wgpu::Device, w: u32, h: u32) {
        let w = w.max(1);
        let h = h.max(1);
        if w == self.width && h == self.height {
            return;
        }
        self.width = w;
        self.height = h;
        self.pt = Self::create_post_targets(device, &self.post_pass_bgl, &self.black_view, w, h);
    }

    pub fn set_tod(&mut self, queue: &wgpu::Queue, idx: usize) {
        self.tod_idx = idx % TOD_PRESETS.len();
        let preset = TOD_PRESETS[self.tod_idx];
        self.look = LookFrame::new(preset.hour);
        self.bake_sky_dome(queue);
    }

    fn bake_sky_dome(&self, queue: &wgpu::Queue) {
        let (w, h) = (256usize, 128usize);
        let mut pixels = vec![0u16; w * h * 4];
        let preset = TOD_PRESETS[self.tod_idx];
        let night_k = preset.night as f64;
        for j in 0..h {
            let v = (j as f64 + 0.5) / h as f64;
            let elev = (0.5 - v) * std::f64::consts::PI;
            let (se, ce) = elev.sin_cos();
            for i in 0..w {
                let u = (i as f64 + 0.5) / w as f64;
                let az = (u - 0.5) * std::f64::consts::TAU;
                let d = [ce * az.cos(), se, ce * az.sin()];
                let mut c = self.look.model.dome(d);
                if night_k > 0.5 {
                    let horizon = (1.0 - se.max(0.0)).powf(3.0);
                    c[0] = c[0].max(0.008 + 0.032 * horizon);
                    c[1] = c[1].max(0.012 + 0.038 * horizon);
                    c[2] = c[2].max(0.025 + 0.055 * horizon);
                }
                let o = (j * w + i) * 4;
                pixels[o] = f32_to_f16(c[0].max(0.0) as f32);
                pixels[o + 1] = f32_to_f16(c[1].max(0.0) as f32);
                pixels[o + 2] = f32_to_f16(c[2].max(0.0) as f32);
                pixels[o + 3] = f32_to_f16(1.0);
            }
        }
        queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &self.sky_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            bytemuck::cast_slice(&pixels),
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some((w * 8) as u32), rows_per_image: Some(h as u32) },
            wgpu::Extent3d { width: w as u32, height: h as u32, depth_or_array_layers: 1 },
        );
    }

    pub fn set_far_terrain(&mut self, device: &wgpu::Device, verts: &[WorldVertex], indices: &[u32]) {
        if indices.is_empty() { return; }
        let vb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("far-terr-v"), contents: bytemuck::cast_slice(verts), usage: wgpu::BufferUsages::VERTEX });
        let ib = device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("far-terr-i"), contents: bytemuck::cast_slice(indices), usage: wgpu::BufferUsages::INDEX });
        self.far_terrain = Some((vb, ib, indices.len() as u32));
    }

    pub fn set_landmarks(&mut self, device: &wgpu::Device, verts: &[WorldVertex], indices: &[u32]) {
        if indices.is_empty() { return; }
        let vb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("lm-v"), contents: bytemuck::cast_slice(verts), usage: wgpu::BufferUsages::VERTEX });
        let ib = device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("lm-i"), contents: bytemuck::cast_slice(indices), usage: wgpu::BufferUsages::INDEX });
        self.landmarks = Some((vb, ib, indices.len() as u32));
    }

    pub fn upload_far_sector(&mut self, device: &wgpu::Device, sx: i32, sz: i32, instances: &[FarBlockInstance]) {
        if instances.is_empty() { return; }
        let buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("far-sec"), contents: bytemuck::cast_slice(instances), usage: wgpu::BufferUsages::VERTEX });
        self.far_sectors.insert((sx, sz), GpuFarSector { sx, sz, inst_buf: buf, count: instances.len() as u32 });
    }

    pub fn has_far_sector(&self, sx: i32, sz: i32) -> bool {
        self.far_sectors.contains_key(&(sx, sz))
    }

    pub fn prune_far_sectors(&mut self, cx: i32, cz: i32, max_r: i32) {
        self.far_sectors.retain(|&(sx, sz), _| (sx - cx).abs() <= max_r && (sz - cz).abs() <= max_r);
    }

    pub fn upload_tile(&mut self, device: &wgpu::Device, tile: &BuiltTile) {
        let world_vbuf = (!tile.world_indices.is_empty()).then(|| device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("tile-wv"), contents: bytemuck::cast_slice(&tile.world_verts), usage: wgpu::BufferUsages::VERTEX }));
        let world_ibuf = (!tile.world_indices.is_empty()).then(|| device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("tile-wi"), contents: bytemuck::cast_slice(&tile.world_indices), usage: wgpu::BufferUsages::INDEX }));
        let facade_vbuf = (!tile.facade_indices.is_empty()).then(|| device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("tile-fv"), contents: bytemuck::cast_slice(&tile.facade_verts), usage: wgpu::BufferUsages::VERTEX }));
        let facade_ibuf = (!tile.facade_indices.is_empty()).then(|| device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("tile-fi"), contents: bytemuck::cast_slice(&tile.facade_indices), usage: wgpu::BufferUsages::INDEX }));
        self.tiles.insert(
            (tile.tx, tile.tz),
            GpuTile {
                bounds_min: Vec3::from(tile.bounds_min),
                bounds_max: Vec3::from(tile.bounds_max),
                world_vbuf,
                world_ibuf,
                world_icount: tile.world_indices.len() as u32,
                facade_vbuf,
                facade_ibuf,
                facade_icount: tile.facade_indices.len() as u32,
                cars: tile.cars.clone(),
            },
        );
        self.set_mask(tile.tx, tile.tz, 255);
    }

    pub fn remove_tile(&mut self, tx: i32, tz: i32) {
        if self.tiles.remove(&(tx, tz)).is_some() {
            self.set_mask(tx, tz, 0);
        }
    }

    fn set_mask(&mut self, tx: i32, tz: i32, val: u8) {
        let ix = tx - self.tile_range[0];
        let iz = tz - self.tile_range[2];
        if ix >= 0 && iz >= 0 && (ix as u32) < self.mask_w && (iz as u32) < self.mask_h {
            self.tile_mask_data[iz as usize * self.mask_w as usize + ix as usize] = val;
            self.mask_dirty = true;
        }
    }

    fn run_post_pass(
        encoder: &mut wgpu::CommandEncoder,
        pipe: &wgpu::RenderPipeline,
        frame_bg: &wgpu::BindGroup,
        pass_bg: &wgpu::BindGroup,
        target: &wgpu::TextureView,
        label: &str,
    ) {
        let mut rp = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some(label),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
                resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
        });
        rp.set_pipeline(pipe);
        rp.set_bind_group(0, frame_bg, &[]);
        rp.set_bind_group(1, pass_bg, &[]);
        rp.draw(0..3, 0..1);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn render_to_view(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        camera: &Camera,
        time: f32,
        extra_cars: &[yt_world::CarSpawn],
        transit: &[TransitInstance],
    ) -> FrameStats {
        if self.mask_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.tile_mask_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.tile_mask_data,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.mask_w), rows_per_image: Some(self.mask_h) },
                wgpu::Extent3d { width: self.mask_w, height: self.mask_h, depth_or_array_layers: 1 },
            );
            self.mask_dirty = false;
        }

        let aspect = self.width as f32 / self.height.max(1) as f32;
        let view = camera.view_matrix();
        let proj = camera.proj_matrix(aspect);
        let vp = proj * view;
        let inv_vp = vp.inverse();
        let inv_proj = proj.inverse();
        let inv_view = view.inverse();
        let frustum = Frustum::from_vp(vp);

        let preset = TOD_PRESETS[self.tod_idx];
        let key_dir = Vec3::new(self.look.key_dir[0] as f32, self.look.key_dir[1] as f32, self.look.key_dir[2] as f32).normalize_or(Vec3::Y);
        let sun_dir = if key_dir.y < 0.08 { Vec3::new(key_dir.x, 0.25, key_dir.z).normalize() } else { key_dir };

        let sh_rad = if self.quality == Quality::High { 300.0 } else { 190.0 };
        let snap = sh_rad * 2.0 / SHADOW_SIZE as f32;
        let focus = camera.pos + camera.forward() * (sh_rad * 0.42);
        let focus_snapped = Vec3::new((focus.x / snap).floor() * snap, focus.y.clamp(0.0, 200.0), (focus.z / snap).floor() * snap);
        let sun_pos = focus_snapped + sun_dir * 450.0;
        let sun_view = Mat4::look_at_rh(sun_pos, focus_snapped, Vec3::Y);
        let sun_proj = Mat4::orthographic_rh(-sh_rad, sh_rad, -sh_rad, sh_rad, 10.0, 1100.0);
        let sun_vp = sun_proj * sun_view;

        let sh_strength = if self.options.shadows && preset.night < 0.6 {
            (self.look.shadow_strength as f32).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let key_scale = if preset.night > 0.6 { 0.08 } else { 0.88 };
        let uniforms = FrameUniforms {
            view_proj: vp.to_cols_array_2d(),
            inv_view_proj: inv_vp.to_cols_array_2d(),
            view: view.to_cols_array_2d(),
            proj: proj.to_cols_array_2d(),
            inv_proj: inv_proj.to_cols_array_2d(),
            inv_view: inv_view.to_cols_array_2d(),
            sun_vp: sun_vp.to_cols_array_2d(),
            cam_pos: [camera.pos.x, camera.pos.y, camera.pos.z, time],
            sun_dir: [sun_dir.x, sun_dir.y, sun_dir.z, preset.night],
            sun_col: [
                (self.look.key[0] as f32 * key_scale).max(0.02),
                (self.look.key[1] as f32 * key_scale).max(0.02),
                (self.look.key[2] as f32 * key_scale).max(0.03),
                sh_strength,
            ],
            sky_col: [
                (self.look.hemi_sky[0] as f32 * 0.45 + 0.04).max(0.03),
                (self.look.hemi_sky[1] as f32 * 0.45 + 0.05).max(0.04),
                (self.look.hemi_sky[2] as f32 * 0.45 + 0.07).max(0.06),
                preset.wet,
            ],
            ground_col: [
                (self.look.hemi_ground[0] as f32 * 0.35 + 0.03).max(0.02),
                (self.look.hemi_ground[1] as f32 * 0.35 + 0.03).max(0.02),
                (self.look.hemi_ground[2] as f32 * 0.35 + 0.03).max(0.02),
                preset.cloud_cover,
            ],
            fog_col: [0.6, 0.7, 0.85, preset.fog_density],
            tile_range: [
                self.tile_range[0] as f32 * yt_data::TILE_SIZE,
                self.tile_range[2] as f32 * yt_data::TILE_SIZE,
                self.mask_w as f32 * yt_data::TILE_SIZE,
                self.mask_h as f32 * yt_data::TILE_SIZE,
            ],
            post_params: [
                (self.look.exposure as f32).clamp(0.12, 2.5) * preset.exposure_mul,
                preset.fog_height,
                1.10,
                1.06,
            ],
            disc_col: [
                self.look.disc[0] as f32,
                self.look.disc[1] as f32,
                self.look.disc[2] as f32,
                (self.look.disc_radius as f32).max(0.012),
            ],
            res_flags: [
                self.width as f32,
                self.height as f32,
                if self.options.ao { 1.0 } else { 0.0 },
                if self.options.ssr { 1.0 } else { 0.0 },
            ],
            bloom_flags: [
                if self.options.bloom { preset.bloom_strength } else { 0.0 },
                if self.options.fxaa { 1.0 } else { 0.0 },
                camera.near,
                camera.far,
            ],
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&uniforms));

        // Gather visible tiles & car instances
        let mut vis_keys = Vec::with_capacity(self.tiles.len());
        let mut car_buckets: Vec<Vec<CarInstance>> = vec![Vec::new(); self.car_models.len()];
        let car_max_d2 = match self.quality {
            Quality::High => 420.0_f32.powi(2),
            Quality::Medium => 300.0_f32.powi(2),
            Quality::Low => 200.0_f32.powi(2),
        };
        for (&key, tile) in &self.tiles {
            if frustum.intersects_aabb(tile.bounds_min, tile.bounds_max) {
                vis_keys.push(key);
                if !self.car_models.is_empty() {
                    for c in &tile.cars {
                        let dx = c.pos[0] - camera.pos.x;
                        let dz = c.pos[2] - camera.pos.z;
                        if dx * dx + dz * dz < car_max_d2 {
                            let idx = (c.kind as usize) % self.car_models.len();
                            car_buckets[idx].push(CarInstance {
                                pos_yaw: [c.pos[0], c.pos[1], c.pos[2], c.heading],
                                paint: [c.color[0], c.color[1], c.color[2], c.pitch],
                            });
                        }
                    }
                }
            }
        }
        if !self.car_models.is_empty() {
            for c in extra_cars {
                let idx = (c.kind as usize) % self.car_models.len();
                car_buckets[idx].push(CarInstance {
                    pos_yaw: [c.pos[0], c.pos[1], c.pos[2], c.heading],
                    paint: [c.color[0], c.color[1], c.color[2], c.pitch],
                });
            }
        }
        let mut total_cars = 0u32;
        for (i, list) in car_buckets.iter().enumerate() {
            total_cars += list.len() as u32;
            if list.is_empty() { continue; }
            if list.len() > self.car_inst_caps[i] {
                let new_cap = list.len().next_power_of_two();
                self.car_inst_bufs[i] = device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("car-inst"),
                    size: (new_cap * std::mem::size_of::<CarInstance>()) as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                self.car_inst_caps[i] = new_cap;
            }
            queue.write_buffer(&self.car_inst_bufs[i], 0, bytemuck::cast_slice(list));
        }

        let mut transit_buckets: HashMap<u8, Vec<TransitGpuInst>> = HashMap::new();
        let transit_max_d2 = match self.quality {
            Quality::High => 4500.0_f32.powi(2),
            Quality::Medium => 3000.0_f32.powi(2),
            Quality::Low => 1800.0_f32.powi(2),
        };
        for ti in transit {
            let dx = ti.pos[0] - camera.pos.x;
            let dz = ti.pos[2] - camera.pos.z;
            if dx * dx + dz * dz > transit_max_d2 {
                continue;
            }
            let cols = ti.model_matrix().to_cols_array_2d();
            transit_buckets.entry(ti.kind).or_default().push(TransitGpuInst {
                m0: cols[0],
                m1: cols[1],
                m2: cols[2],
                m3: cols[3],
            });
        }
        for (&kind, list) in &transit_buckets {
            if let Some(gm) = self.transit_meshes.get_mut(&kind) {
                if list.len() > gm.inst_cap {
                    let new_cap = list.len().next_power_of_two();
                    gm.inst_buf = device.create_buffer(&wgpu::BufferDescriptor {
                        label: Some("transit-inst"),
                        size: (new_cap * std::mem::size_of::<TransitGpuInst>()) as u64,
                        usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                        mapped_at_creation: false,
                    });
                    gm.inst_cap = new_cap;
                }
                queue.write_buffer(&gm.inst_buf, 0, bytemuck::cast_slice(list));
            }
        }

        let mut stats = FrameStats {
            draw_calls: 0,
            triangles: 0,
            visible_tiles: vis_keys.len() as u32,
            loaded_tiles: self.tiles.len() as u32,
            car_instances: total_cars,
        };

        // ---- Pass 0: Sun Shadow Map ----
        if sh_strength > 0.01 {
            let mut sp = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("shadow-pass"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.shadow_view,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            sp.set_bind_group(0, &self.shadow_bg, &[]);
            sp.set_pipeline(&self.shadow_facade_pipe);
            for key in &vis_keys {
                let t = &self.tiles[key];
                let center = (t.bounds_min + t.bounds_max) * 0.5;
                if (center - focus_snapped).length_squared() > (sh_rad + 420.0).powi(2) { continue; }
                if let (Some(vb), Some(ib)) = (&t.facade_vbuf, &t.facade_ibuf) {
                    sp.set_vertex_buffer(0, vb.slice(..));
                    sp.set_index_buffer(ib.slice(..), wgpu::IndexFormat::Uint32);
                    sp.draw_indexed(0..t.facade_icount, 0, 0..1);
                    stats.draw_calls += 1;
                    stats.triangles += (t.facade_icount / 3) as u64;
                }
            }
            sp.set_pipeline(&self.shadow_world_pipe);
            if let Some((vb, ib, cnt)) = &self.landmarks {
                sp.set_vertex_buffer(0, vb.slice(..));
                sp.set_index_buffer(ib.slice(..), wgpu::IndexFormat::Uint32);
                sp.draw_indexed(0..*cnt, 0, 0..1);
                stats.draw_calls += 1;
                stats.triangles += (*cnt / 3) as u64;
            }
            for key in &vis_keys {
                let t = &self.tiles[key];
                let center = (t.bounds_min + t.bounds_max) * 0.5;
                if (center - focus_snapped).length_squared() > (sh_rad + 420.0).powi(2) { continue; }
                if let (Some(vb), Some(ib)) = (&t.world_vbuf, &t.world_ibuf) {
                    sp.set_vertex_buffer(0, vb.slice(..));
                    sp.set_index_buffer(ib.slice(..), wgpu::IndexFormat::Uint32);
                    sp.draw_indexed(0..t.world_icount, 0, 0..1);
                    stats.draw_calls += 1;
                    stats.triangles += (t.world_icount / 3) as u64;
                }
            }
        }

        // ---- Pass 1: HDR Scene Pass ----
        {
            let mut rp = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("hdr-scene"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &self.pt.hdr_view,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.pt.depth_view,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            rp.set_bind_group(0, &self.frame_bg, &[]);

            if let Some((vb, ib, cnt)) = &self.far_terrain {
                rp.set_pipeline(&self.far_terrain_pipe);
                rp.set_vertex_buffer(0, vb.slice(..));
                rp.set_index_buffer(ib.slice(..), wgpu::IndexFormat::Uint32);
                rp.draw_indexed(0..*cnt, 0, 0..1);
                stats.draw_calls += 1;
                stats.triangles += (*cnt / 3) as u64;
            }

            let far_dens = self.options.far_density;
            let c_sx = (camera.pos.x / yt_data::FAR_SECTOR_SIZE).floor() as i32;
            let c_sz = (camera.pos.z / yt_data::FAR_SECTOR_SIZE).floor() as i32;
            let max_sr = if self.quality == Quality::High { 3 } else { 2 };
            rp.set_pipeline(&self.far_block_pipe);
            rp.set_vertex_buffer(0, self.far_box_vbuf.slice(..));
            rp.set_index_buffer(self.far_box_ibuf.slice(..), wgpu::IndexFormat::Uint32);
            for sec in self.far_sectors.values() {
                if (sec.sx - c_sx).abs() > max_sr || (sec.sz - c_sz).abs() > max_sr { continue; }
                let draw_n = ((sec.count as f32 * far_dens).round() as u32).max(1).min(sec.count);
                rp.set_vertex_buffer(1, sec.inst_buf.slice(..));
                rp.draw_indexed(0..self.far_box_icount, 0, 0..draw_n);
                stats.draw_calls += 1;
                stats.triangles += (self.far_box_icount / 3) as u64 * draw_n as u64;
            }

            rp.set_pipeline(&self.world_pipe);
            if let Some((vb, ib, cnt)) = &self.landmarks {
                rp.set_vertex_buffer(0, vb.slice(..));
                rp.set_index_buffer(ib.slice(..), wgpu::IndexFormat::Uint32);
                rp.draw_indexed(0..*cnt, 0, 0..1);
                stats.draw_calls += 1;
                stats.triangles += (*cnt / 3) as u64;
            }
            for key in &vis_keys {
                let t = &self.tiles[key];
                if let (Some(vb), Some(ib)) = (&t.world_vbuf, &t.world_ibuf) {
                    rp.set_vertex_buffer(0, vb.slice(..));
                    rp.set_index_buffer(ib.slice(..), wgpu::IndexFormat::Uint32);
                    rp.draw_indexed(0..t.world_icount, 0, 0..1);
                    stats.draw_calls += 1;
                    stats.triangles += (t.world_icount / 3) as u64;
                }
            }

            rp.set_pipeline(&self.facade_pipe);
            for key in &vis_keys {
                let t = &self.tiles[key];
                if let (Some(vb), Some(ib)) = (&t.facade_vbuf, &t.facade_ibuf) {
                    rp.set_vertex_buffer(0, vb.slice(..));
                    rp.set_index_buffer(ib.slice(..), wgpu::IndexFormat::Uint32);
                    rp.draw_indexed(0..t.facade_icount, 0, 0..1);
                    stats.draw_calls += 1;
                    stats.triangles += (t.facade_icount / 3) as u64;
                }
            }

            if !self.car_models.is_empty() {
                rp.set_pipeline(&self.car_pipe);
                for (i, model) in self.car_models.iter().enumerate() {
                    let count = car_buckets[i].len() as u32;
                    if count == 0 { continue; }
                    rp.set_bind_group(1, &model.bind_group, &[]);
                    rp.set_vertex_buffer(0, model.vbuf.slice(..));
                    rp.set_vertex_buffer(1, self.car_inst_bufs[i].slice(..));
                    rp.set_index_buffer(model.ibuf.slice(..), wgpu::IndexFormat::Uint32);
                    rp.draw_indexed(0..model.index_count, 0, 0..count);
                    stats.draw_calls += 1;
                    stats.triangles += (model.index_count / 3) as u64 * count as u64;
                }
            }

            if !transit_buckets.is_empty() {
                rp.set_pipeline(&self.transit_pipe);
                for (&kind, list) in &transit_buckets {
                    let count = list.len() as u32;
                    if count == 0 { continue; }
                    if let Some(gm) = self.transit_meshes.get(&kind) {
                        rp.set_vertex_buffer(0, gm.vbuf.slice(..));
                        rp.set_vertex_buffer(1, gm.inst_buf.slice(..));
                        rp.set_index_buffer(gm.ibuf.slice(..), wgpu::IndexFormat::Uint32);
                        rp.draw_indexed(0..gm.index_count, 0, 0..count);
                        stats.draw_calls += 1;
                        stats.triangles += (gm.index_count / 3) as u64 * count as u64;
                    }
                }
            }

            rp.set_pipeline(&self.water_pipe);
            rp.draw(0..6, 0..1);
            stats.draw_calls += 1;
            stats.triangles += 2;

            rp.set_pipeline(&self.sky_pipe);
            rp.draw(0..3, 0..1);
            stats.draw_calls += 1;
            stats.triangles += 1;
        }

        // ---- Pass 2: Half-Res GTAO + Bilateral Blur ----
        if self.options.ao {
            Self::run_post_pass(encoder, &self.gtao_pipe, &self.post_frame_bg, &self.pt.gtao_bg, &self.pt.ao1_view, "gtao");
            Self::run_post_pass(encoder, &self.ao_blur_pipe, &self.post_frame_bg, &self.pt.ao_blur_h_bg, &self.pt.ao2_view, "ao-blur-h");
            Self::run_post_pass(encoder, &self.ao_blur_pipe, &self.post_frame_bg, &self.pt.ao_blur_v_bg, &self.pt.ao1_view, "ao-blur-v");
            stats.draw_calls += 3;
        }

        // ---- Pass 3: Composite (Multi-Bounce AO + Contact Shadows + Water/Wet SSR + Aerial Fog) ----
        Self::run_post_pass(encoder, &self.comp_pipe, &self.post_frame_bg, &self.pt.comp_bg, &self.pt.comp_view, "composite");
        stats.draw_calls += 1;

        // ---- Pass 4: 5-Mip Karis HDR Bloom ----
        if self.options.bloom {
            for i in 0..BLOOM_MIPS {
                Self::run_post_pass(encoder, &self.bloom_down_pipe, &self.post_frame_bg, &self.pt.bloom_down_bgs[i], &self.pt.bloom_down_views[i], "bloom-d");
            }
            for (k, i) in (0..BLOOM_MIPS - 1).rev().enumerate() {
                Self::run_post_pass(encoder, &self.bloom_up_pipe, &self.post_frame_bg, &self.pt.bloom_up_bgs[k], &self.pt.bloom_up_views[i], "bloom-u");
            }
            stats.draw_calls += (BLOOM_MIPS * 2 - 1) as u32;
            Self::run_post_pass(encoder, &self.finish_pipe, &self.post_frame_bg, &self.pt.finish_bloom_bg, target_view, "finish");
        } else {
            Self::run_post_pass(encoder, &self.finish_pipe, &self.post_frame_bg, &self.pt.finish_plain_bg, target_view, "finish");
        }
        stats.draw_calls += 1;

        stats
    }

    #[allow(clippy::too_many_arguments)]
    pub fn capture_png(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        camera: &Camera,
        time: f32,
        extra_cars: &[yt_world::CarSpawn],
        transit: &[TransitInstance],
        out_path: &Path,
    ) -> Result<FrameStats> {
        let w = self.width;
        let h = self.height;
        let out_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("shot-rt"),
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.surface_format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let out_view = out_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("shot-enc") });
        let stats = self.render_to_view(device, queue, &mut encoder, &out_view, camera, time, extra_cars, transit);

        let unpadded = w * 4;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded = unpadded.div_ceil(align) * align;
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("shot-readback"),
            size: (padded * h) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo { texture: &out_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            wgpu::TexelCopyBufferInfo { buffer: &readback, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(padded), rows_per_image: Some(h) } },
            wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        );
        queue.submit(Some(encoder.finish()));

        let slice = readback.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| { let _ = tx.send(res); });
        device.poll(wgpu::Maintain::Wait);
        rx.recv()??;

        let is_bgra = matches!(self.surface_format, wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb);
        let mapped = slice.get_mapped_range();
        let mut rgba = Vec::with_capacity((w * h * 4) as usize);
        for row in 0..h as usize {
            let start = row * padded as usize;
            let row_slice = &mapped[start..start + unpadded as usize];
            if is_bgra {
                for px in row_slice.chunks_exact(4) {
                    rgba.extend_from_slice(&[px[2], px[1], px[0], px[3]]);
                }
            } else {
                rgba.extend_from_slice(row_slice);
            }
        }
        drop(mapped);
        readback.unmap();

        if let Some(parent) = out_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        image::save_buffer(out_path, &rgba, w, h, image::ColorType::Rgba8)?;
        Ok(stats)
    }
}
