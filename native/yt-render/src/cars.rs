use anyhow::Result;
use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Vec3};
use std::path::Path;
use wgpu::util::DeviceExt;

pub const HQ_CAR_NAMES: [&str; 10] = [
    "sedan",
    "hatchback",
    "compact",
    "coupe",
    "sport",
    "suv",
    "offroad",
    "pickup",
    "minivan",
    "wagon",
];

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct CarVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub part_id: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct CarInstance {
    pub pos_yaw: [f32; 4],
    pub paint: [f32; 4],
}

pub struct GpuCarModel {
    pub name: &'static str,
    pub vbuf: wgpu::Buffer,
    pub ibuf: wgpu::Buffer,
    pub index_count: u32,
    pub bind_group: wgpu::BindGroup,
}

fn upload_rgba_tex(device: &wgpu::Device, queue: &wgpu::Queue, rgba: &[u8], w: u32, h: u32, srgb: bool, label: &str) -> wgpu::TextureView {
    let format = if srgb {
        wgpu::TextureFormat::Rgba8UnormSrgb
    } else {
        wgpu::TextureFormat::Rgba8Unorm
    };
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        rgba,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(4 * w),
            rows_per_image: Some(h),
        },
        wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
    );
    tex.create_view(&wgpu::TextureViewDescriptor::default())
}

fn fallback_tex(device: &wgpu::Device, queue: &wgpu::Queue, rgba: [u8; 4], label: &str) -> wgpu::TextureView {
    upload_rgba_tex(device, queue, &rgba, 1, 1, true, label)
}

fn decode_gltf_image(doc: &gltf::Document, bin: &[u8], img_idx: usize) -> Option<(Vec<u8>, u32, u32)> {
    let img = doc.images().nth(img_idx)?;
    let bytes = match img.source() {
        gltf::image::Source::View { view, .. } => {
            bin.get(view.offset()..view.offset() + view.length())?
        }
        gltf::image::Source::Uri { .. } => return None,
    };
    let decoded = image::load_from_memory(bytes).ok()?.to_rgba8();
    let (w, h) = decoded.dimensions();
    Some((decoded.into_raw(), w, h))
}

fn collect_node(
    node: &gltf::Node,
    parent: Mat4,
    bin: &[u8],
    verts: &mut Vec<CarVertex>,
    indices: &mut Vec<u32>,
) {
    let local = Mat4::from_cols_array_2d(&node.transform().matrix());
    let world = parent * local;
    let nmat = world.inverse().transpose();

    if let Some(mesh) = node.mesh() {
        for prim in mesh.primitives() {
            let mat_name = prim.material().name().unwrap_or("").to_lowercase();
            let part_id = if mat_name.contains("body") {
                0u32
            } else if mat_name.contains("glass") {
                1u32
            } else if mat_name.contains("optics") {
                2u32
            } else {
                3u32
            };
            let reader = prim.reader(|_| Some(bin));
            let Some(positions) = reader.read_positions() else { continue; };
            let pos_vec: Vec<[f32; 3]> = positions.collect();
            let norm_vec: Vec<[f32; 3]> = reader
                .read_normals()
                .map(|it| it.collect())
                .unwrap_or_else(|| vec![[0.0, 1.0, 0.0]; pos_vec.len()]);
            let uv_vec: Vec<[f32; 2]> = reader
                .read_tex_coords(0)
                .map(|it| it.into_f32().collect())
                .unwrap_or_else(|| vec![[0.0, 0.0]; pos_vec.len()]);

            let base = verts.len() as u32;
            for i in 0..pos_vec.len() {
                let p = world.transform_point3(Vec3::from(pos_vec[i]));
                let n = nmat.transform_vector3(Vec3::from(norm_vec[i])).normalize_or(Vec3::Y);
                verts.push(CarVertex {
                    pos: p.to_array(),
                    normal: n.to_array(),
                    uv: uv_vec[i],
                    part_id,
                });
            }
            if let Some(idx_it) = reader.read_indices() {
                for idx in idx_it.into_u32() {
                    indices.push(base + idx);
                }
            } else {
                for i in 0..pos_vec.len() as u32 {
                    indices.push(base + i);
                }
            }
        }
    }

    for child in node.children() {
        collect_node(&child, world, bin, verts, indices);
    }
}

pub fn load_hq_cars(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    car_bgl: &wgpu::BindGroupLayout,
    models_dir: &Path,
) -> Vec<GpuCarModel> {
    let mut out = Vec::new();
    for &name in &HQ_CAR_NAMES {
        let path = models_dir.join(format!("{}.glb", name));
        if !path.exists() {
            continue;
        }
        match load_one_car(device, queue, car_bgl, name, &path) {
            Ok(m) => out.push(m),
            Err(e) => eprintln!("Warning: could not load HQ car {:?}: {}", path, e),
        }
    }
    out
}

fn load_one_car(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    car_bgl: &wgpu::BindGroupLayout,
    name: &'static str,
    path: &Path,
) -> Result<GpuCarModel> {
    let glb = gltf::Gltf::open(path)?;
    let bin = glb.blob.as_deref().unwrap_or(&[]);
    let doc = glb.document;

    let mut verts = Vec::with_capacity(8192);
    let mut indices = Vec::with_capacity(24576);
    if let Some(scene) = doc.default_scene().or_else(|| doc.scenes().next()) {
        for node in scene.nodes() {
            collect_node(&node, Mat4::IDENTITY, bin, &mut verts, &mut indices);
        }
    }

    let mut body_view = None;
    let mut optics_view = None;
    let mut wheel_view = None;

    for mat in doc.materials() {
        let mn = mat.name().unwrap_or("").to_lowercase();
        let Some(tex) = mat.pbr_metallic_roughness().base_color_texture() else { continue; };
        let img_idx = tex.texture().source().index();
        if let Some((rgba, w, h)) = decode_gltf_image(&doc, bin, img_idx) {
            if mn.contains("body") && body_view.is_none() {
                body_view = Some(upload_rgba_tex(device, queue, &rgba, w, h, true, "car-body"));
            } else if mn.contains("optics") && optics_view.is_none() {
                optics_view = Some(upload_rgba_tex(device, queue, &rgba, w, h, true, "car-optics"));
            } else if !mn.contains("glass") && wheel_view.is_none() {
                wheel_view = Some(upload_rgba_tex(device, queue, &rgba, w, h, true, "car-wheel"));
            }
        }
    }

    let bv = body_view.unwrap_or_else(|| fallback_tex(device, queue, [220, 220, 220, 255], "car-body-fb"));
    let ov = optics_view.unwrap_or_else(|| fallback_tex(device, queue, [255, 240, 200, 255], "car-opt-fb"));
    let wv = wheel_view.unwrap_or_else(|| fallback_tex(device, queue, [40, 42, 46, 255], "car-whl-fb"));

    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(name),
        layout: car_bgl,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&bv) },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&ov) },
            wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&wv) },
        ],
    });

    let vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(name),
        contents: bytemuck::cast_slice(&verts),
        usage: wgpu::BufferUsages::VERTEX,
    });
    let ibuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(name),
        contents: bytemuck::cast_slice(&indices),
        usage: wgpu::BufferUsages::INDEX,
    });

    Ok(GpuCarModel {
        name,
        vbuf,
        ibuf,
        index_count: indices.len() as u32,
        bind_group,
    })
}
