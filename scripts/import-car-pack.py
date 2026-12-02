#!/usr/bin/env python3
"""
Splits generic_passenger_car_pack.glb into 10 standalone, clean, WebP-optimized,
ground-aligned (+Y up, +Z forward, +X left) GLB vehicles in public/models/hq/.
Also extracts a pixel-perfect paint mask from each car's PBR MetallicRoughness map
into the Body BaseColor alpha channel (neutralizing painted body sheet metal to
luminance-normalized white so any paint color tints cleanly while grilles, chrome,
rubber trim, and baked AO seams stay 100% untouched).
"""
import io, json, math, os, struct
from PIL import Image

SRC = r'c:\Users\Safak\Downloads\generic_passenger_car_pack.glb'
OUT_DIR = r'C:\Users\Safak\Desktop\Projeler\yeditepe-istanbul\public\models\hq'
os.makedirs(OUT_DIR, exist_ok=True)

# Exact car definitions: (id, body_node_idx, [wheel_node_indices], target_length_m, baked_rot_from_wheel)
CARS = [
    ('compact',   11, [3, 5, 7, 9],         4.05, False),
    ('coupe',     15, [19, 21, 23, 25],     4.52, True),
    ('hatchback', 27, [31, 33, 35, 37],     4.35, False),
    ('minivan',   41, [39, 45, 47, 49],     4.95, False),
    ('offroad',   53, [51, 57, 59, 61],     4.55, False),
    ('pickup',    65, [63, 69, 71, 73],     5.35, False),
    ('sedan',     75, [79, 81, 83, 85],     4.62, False),
    ('sport',     95, [87, 89, 91, 93],     4.55, False),
    ('suv',      102, [99, 106, 109, 112],  4.68, False),
    ('wagon',    115, [119, 121, 123, 125], 4.70, False),
]

with open(SRC, 'rb') as f:
    raw = f.read()
jlen = struct.unpack_from('<I', raw, 12)[0]
gltf = json.loads(raw[20:20 + jlen])
bin_off = 20 + jlen + 8
bin_data = raw[bin_off:]

def read_accessor(acc_idx):
    acc = gltf['accessors'][acc_idx]
    bv = gltf['bufferViews'][acc['bufferView']]
    off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    count = acc['count']
    ct = acc['componentType']
    fmt_c = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}[ct]
    ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[acc['type']]
    stride = bv.get('byteStride', struct.calcsize('<' + fmt_c) * ncomp)
    s = struct.Struct('<' + fmt_c * ncomp)
    out = []
    for i in range(count):
        vals = s.unpack_from(bin_data, off + i * stride)
        out.append(vals[0] if ncomp == 1 else vals)
    return out

def mat4_inv_rigid(m):
    # Column-major 4x4 rigid transform (orthonormal 3x3 + translation)
    r00, r10, r20 = m[0], m[1], m[2]
    r01, r11, r21 = m[4], m[5], m[6]
    r02, r12, r22 = m[8], m[9], m[10]
    tx, ty, tz = m[12], m[13], m[14]
    def apply_pt(x, y, z):
        dx, dy, dz = x - tx, y - ty, z - tz
        return (
            r00 * dx + r10 * dy + r20 * dz,
            r01 * dx + r11 * dy + r21 * dz,
            r02 * dx + r12 * dy + r22 * dz,
        )
    return apply_pt

def mat4_apply_pt(m, x, y, z):
    return (
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    )

def mat4_apply_dir(m, x, y, z):
    nx = m[0] * x + m[4] * y + m[8] * z
    ny = m[1] * x + m[5] * y + m[9] * z
    nz = m[2] * x + m[6] * y + m[10] * z
    l = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
    return (nx / l, ny / l, nz / l)

def get_image_bytes(tex_idx):
    img_idx = gltf['textures'][tex_idx]['source']
    img = gltf['images'][img_idx]
    bv = gltf['bufferViews'][img['bufferView']]
    off = bv.get('byteOffset', 0)
    return bin_data[off:off + bv['byteLength']]

def process_body_basecolor(base_bytes, mr_bytes, size=1024):
    """
    Neutralize painted body sheet metal to luminance-normalized white (preserving AO seams),
    keep grilles/trim/chrome/rubber untouched, and store the paintMask in the alpha channel.
    """
    im_b = Image.open(io.BytesIO(base_bytes)).convert('RGB').resize((size, size), Image.Resampling.LANCZOS)
    im_mr = Image.open(io.BytesIO(mr_bytes)).convert('RGB').resize((size, size), Image.Resampling.BILINEAR)
    px_b = list(im_b.get_flattened_data())
    px_mr = list(im_mr.get_flattened_data())

    # Identify painted pixels from MetallicRoughness: low roughness (G < 65) AND non-metallic (B < 65)
    # Compute 92nd percentile brightness of painted pixels so dark/colored cars normalize cleanly to crisp white!
    paint_lums = []
    masks = []
    for (r, g, b), (_, rough, metal) in zip(px_b, px_mr):
        is_paint = (rough < 65 and metal < 65)
        if is_paint:
            lum = max(r, g, b)
            paint_lums.append(lum)
            masks.append(255)
        else:
            masks.append(0)

    paint_lums.sort()
    ref_lum = paint_lums[int(len(paint_lums) * 0.92)] if paint_lums else 200
    ref_lum = max(ref_lum, 24)

    out_px = []
    for (r, g, b), m in zip(px_b, masks):
        if m == 255:
            # Preserve AO shading (dark crevices stay dark, clean paint becomes ~248)
            lum = max(r, g, b)
            v = int(min(255, max(42, (lum / ref_lum) * 248)))
            out_px.append((v, v, v, 255))
        else:
            out_px.append((r, g, b, 0))

    out_im = Image.new('RGBA', (size, size))
    out_im.putdata(out_px)
    buf = io.BytesIO()
    out_im.save(buf, format='WEBP', quality=88, method=4)
    return buf.getvalue(), 'image/webp'

def compress_image(img_bytes, size=1024, quality=84):
    im = Image.open(io.BytesIO(img_bytes)).convert('RGB')
    if max(im.size) > size:
        im = im.resize((size, size), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format='WEBP', quality=quality, method=4)
    return buf.getvalue(), 'image/webp'

def pad4(b):
    rem = len(b) % 4
    return b + (b'\x00' * (4 - rem) if rem else b'')

def build_glb(car_id, body_idx, wheel_idxs, target_L, baked_rot):
    body_node = gltf['nodes'][body_idx]
    body_mat = body_node['matrix']
    # If Coupe has baked rotation in its vertices, use its first wheel's rotation matrix to un-rotate!
    if baked_rot:
        wm0 = gltf['nodes'][wheel_idxs[0]]['matrix']
        ref_mat = list(wm0)
        ref_mat[12], ref_mat[13], ref_mat[14] = body_mat[12], body_mat[13], body_mat[14]
    else:
        ref_mat = body_mat
    inv_ref = mat4_inv_rigid(ref_mat)

    # First pass: measure raw local FBX bounds (x=width, y=length [-y=front], z=up) to compute exact uniform scale & ground offset
    def to_car_local(raw_pt, node_mat):
        # Convert from mesh local -> RootNode -> car reference local
        wx, wy, wz = mat4_apply_pt(node_mat, raw_pt[0], raw_pt[1], raw_pt[2])
        lx, ly, lz = inv_ref(wx, wy, wz)
        # FBX local (x, y, z) where +z is up, -y is front -> glTF (+x, +z, -y)
        return (lx, lz, -ly)

    def dir_to_car_local(raw_dir, node_mat):
        wx, wy, wz = mat4_apply_dir(node_mat, raw_dir[0], raw_dir[1], raw_dir[2])
        # Apply transpose of ref_mat rotation
        lx = ref_mat[0] * wx + ref_mat[1] * wy + ref_mat[2] * wz
        ly = ref_mat[4] * wx + ref_mat[5] * wy + ref_mat[6] * wz
        lz = ref_mat[8] * wx + ref_mat[9] * wy + ref_mat[10] * wz
        gx, gy, gz = lx, lz, -ly
        l = math.sqrt(gx * gx + gy * gy + gz * gz) or 1.0
        return (gx / l, gy / l, gz / l)

    # Measure full car bounds (body + wheels) in car_local mm
    all_min = [1e12, 1e12, 1e12]
    all_max = [-1e12, -1e12, -1e12]
    for ci in body_node.get('children', []):
        cn = gltf['nodes'][ci]
        for prim in gltf['meshes'][cn['mesh']]['primitives']:
            for pt in read_accessor(prim['attributes']['POSITION']):
                gx, gy, gz = to_car_local(pt, body_mat)
                for k, v in enumerate((gx, gy, gz)):
                    if v < all_min[k]: all_min[k] = v
                    if v > all_max[k]: all_max[k] = v
    wheel_local_ctrs = []
    wheel_raw_R = 0.0
    for wi in wheel_idxs:
        wn = gltf['nodes'][wi]
        wm = wn['matrix']
        w_min = [1e12, 1e12, 1e12]
        w_max = [-1e12, -1e12, -1e12]
        for ci in wn.get('children', []):
            cn = gltf['nodes'][ci]
            for prim in gltf['meshes'][cn['mesh']]['primitives']:
                for pt in read_accessor(prim['attributes']['POSITION']):
                    gx, gy, gz = to_car_local(pt, wm)
                    for k, v in enumerate((gx, gy, gz)):
                        if v < all_min[k]: all_min[k] = v
                        if v > all_max[k]: all_max[k] = v
                        if v < w_min[k]: w_min[k] = v
                        if v > w_max[k]: w_max[k] = v
        ctr = [(w_min[k] + w_max[k]) * 0.5 for k in range(3)]
        wheel_local_ctrs.append((wi, ctr, w_min, w_max))
        wheel_raw_R = max(wheel_raw_R, (w_max[1] - w_min[1]) * 0.5)

    raw_L = all_max[2] - all_min[2]
    scale = target_L / raw_L
    cx = (all_min[0] + all_max[0]) * 0.5
    cz = (all_min[2] + all_max[2]) * 0.5
    ground_y = all_min[1]

    # Classify 4 wheels as FL (+x,+z), FR (-x,+z), RL (+x,-z), RR (-x,-z)
    # Sort by z descending (front 2 vs rear 2), then x descending (left +x vs right -x)
    wheel_local_ctrs.sort(key=lambda w: w[1][2], reverse=True)
    fronts = sorted(wheel_local_ctrs[:2], key=lambda w: w[1][0], reverse=True)
    rears = sorted(wheel_local_ctrs[2:], key=lambda w: w[1][0], reverse=True)
    named_wheels = [('Wheel_FL', fronts[0]), ('Wheel_FR', fronts[1]), ('Wheel_RL', rears[0]), ('Wheel_RR', rears[1])]

    # Build clean output glTF structures
    out_buf = bytearray()
    out_bvs = []
    out_accs = []
    out_imgs = []
    out_texs = []
    out_mats = []
    out_meshes = []
    out_nodes = []
    mat_map = {}

    def add_bv(raw_bytes, target=None):
        while len(out_buf) % 4: out_buf.append(0)
        off = len(out_buf)
        out_buf.extend(raw_bytes)
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(raw_bytes)}
        if target: bv['target'] = target
        out_bvs.append(bv)
        return len(out_bvs) - 1

    def add_image_tex(img_bytes, mime):
        bv = add_bv(img_bytes)
        out_imgs.append({'bufferView': bv, 'mimeType': mime})
        out_texs.append({'source': len(out_imgs) - 1, 'sampler': 0})
        return len(out_texs) - 1

    def convert_material(orig_mat_idx, role):
        key = (orig_mat_idx, role)
        if key in mat_map: return mat_map[key]
        m = gltf['materials'][orig_mat_idx]
        pbr = m.get('pbrMetallicRoughness', {})
        new_pbr = {}
        new_m = {'name': role, 'pbrMetallicRoughness': new_pbr}
        if role == 'Body':
            bt = pbr.get('baseColorTexture', {}).get('index')
            mt = pbr.get('metallicRoughnessTexture', {}).get('index')
            if bt is not None and mt is not None:
                b_bytes, b_mime = process_body_basecolor(get_image_bytes(bt), get_image_bytes(mt), 1024)
                new_pbr['baseColorTexture'] = {'index': add_image_tex(b_bytes, b_mime)}
                m_bytes, m_mime = compress_image(get_image_bytes(mt), 512, 82)
                new_pbr['metallicRoughnessTexture'] = {'index': add_image_tex(m_bytes, m_mime)}
            elif bt is not None:
                b_bytes, b_mime = compress_image(get_image_bytes(bt), 1024, 86)
                new_pbr['baseColorTexture'] = {'index': add_image_tex(b_bytes, b_mime)}
            new_pbr['metallicFactor'] = 0.85
            new_pbr['roughnessFactor'] = 1.0
        elif role == 'Glass':
            new_pbr['baseColorFactor'] = [0.05, 0.08, 0.11, 0.62]
            new_pbr['metallicFactor'] = 0.25
            new_pbr['roughnessFactor'] = 0.06
            new_m['alphaMode'] = 'BLEND'
            new_m['doubleSided'] = True
        elif role == 'Optics':
            bt = pbr.get('baseColorTexture', {}).get('index')
            if bt is not None:
                b_bytes, b_mime = compress_image(get_image_bytes(bt), 1024, 86)
                new_pbr['baseColorTexture'] = {'index': add_image_tex(b_bytes, b_mime)}
            new_pbr['metallicFactor'] = 0.25
            new_pbr['roughnessFactor'] = 0.12
            new_m['doubleSided'] = True
        else: # Wheel
            bt = pbr.get('baseColorTexture', {}).get('index')
            mt = pbr.get('metallicRoughnessTexture', {}).get('index')
            if bt is not None:
                b_bytes, b_mime = compress_image(get_image_bytes(bt), 512, 84)
                new_pbr['baseColorTexture'] = {'index': add_image_tex(b_bytes, b_mime)}
            if mt is not None:
                m_bytes, m_mime = compress_image(get_image_bytes(mt), 512, 80)
                new_pbr['metallicRoughnessTexture'] = {'index': add_image_tex(m_bytes, m_mime)}
            new_pbr['metallicFactor'] = 0.85
            new_pbr['roughnessFactor'] = 0.9
        out_mats.append(new_m)
        mat_map[key] = len(out_mats) - 1
        return mat_map[key]

    def build_prim(prim, node_mat, offset_xyz, role):
        pts = read_accessor(prim['attributes']['POSITION'])
        nrms = read_accessor(prim['attributes']['NORMAL']) if 'NORMAL' in prim['attributes'] else None
        uvs = read_accessor(prim['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in prim['attributes'] else None
        idxs = read_accessor(prim['indices']) if 'indices' in prim else list(range(len(pts)))

        pos_b = bytearray()
        nrm_b = bytearray()
        uv_b = bytearray()
        pmin = [1e9, 1e9, 1e9]
        pmax = [-1e9, -1e9, -1e9]
        for pt in pts:
            gx, gy, gz = to_car_local(pt, node_mat)
            px = (gx - offset_xyz[0]) * scale
            py = (gy - offset_xyz[1]) * scale
            pz = (gz - offset_xyz[2]) * scale
            pos_b.extend(struct.pack('<3f', px, py, pz))
            for k, v in enumerate((px, py, pz)):
                if v < pmin[k]: pmin[k] = v
                if v > pmax[k]: pmax[k] = v
        if nrms:
            for nr in nrms:
                nx, ny, nz = dir_to_car_local(nr, node_mat)
                nrm_b.extend(struct.pack('<3f', nx, ny, nz))
        if uvs:
            for uv in uvs:
                uv_b.extend(struct.pack('<2f', uv[0], uv[1]))

        attrs = {}
        bv_p = add_bv(pos_b, 34962)
        out_accs.append({'bufferView': bv_p, 'componentType': 5126, 'count': len(pts), 'type': 'VEC3', 'min': pmin, 'max': pmax})
        attrs['POSITION'] = len(out_accs) - 1
        if nrms:
            bv_n = add_bv(nrm_b, 34962)
            out_accs.append({'bufferView': bv_n, 'componentType': 5126, 'count': len(nrms), 'type': 'VEC3'})
            attrs['NORMAL'] = len(out_accs) - 1
        if uvs:
            bv_u = add_bv(uv_b, 34962)
            out_accs.append({'bufferView': bv_u, 'componentType': 5126, 'count': len(uvs), 'type': 'VEC2'})
            attrs['TEXCOORD_0'] = len(out_accs) - 1

        use_u32 = len(pts) > 65535
        idx_b = struct.pack(f'<{len(idxs)}{"I" if use_u32 else "H"}', *idxs)
        bv_i = add_bv(idx_b, 34963)
        out_accs.append({'bufferView': bv_i, 'componentType': 5125 if use_u32 else 5123, 'count': len(idxs), 'type': 'SCALAR'})
        return {'attributes': attrs, 'indices': len(out_accs) - 1, 'material': convert_material(prim['material'], role)}

    root_children = []
    # 1) Body meshes (Body, Glass, Optics)
    for ci in body_node.get('children', []):
        cn = gltf['nodes'][ci]
        role = 'Body' if '_Body_' in cn['name'] else ('Glass' if '_Glass_' in cn['name'] else 'Optics')
        prims = [build_prim(p, body_mat, (cx, ground_y, cz), role) for p in gltf['meshes'][cn['mesh']]['primitives']]
        out_meshes.append({'name': f'Body_{role.lower()}', 'primitives': prims})
        out_nodes.append({'name': f'Body_{role.lower()}', 'mesh': len(out_meshes) - 1})
        root_children.append(len(out_nodes) - 1)

    # 2) 4 Wheel nodes centered at their own origins, translated to exact axle coordinates
    wz_front, wz_rear, wx_abs = 0.0, 0.0, 0.0
    for wname, (wi, ctr, wmin, wmax) in named_wheels:
        wn = gltf['nodes'][wi]
        wm = wn['matrix']
        prims = []
        for ci in wn.get('children', []):
            cn = gltf['nodes'][ci]
            role = 'Body' if '_Body_' in cn['name'] else 'Wheel'
            for p in gltf['meshes'][cn['mesh']]['primitives']:
                prims.append(build_prim(p, wm, ctr, role))
        out_meshes.append({'name': wname, 'primitives': prims})
        tx = (ctr[0] - cx) * scale
        ty = (ctr[1] - ground_y) * scale
        tz = (ctr[2] - cz) * scale
        out_nodes.append({'name': wname, 'mesh': len(out_meshes) - 1, 'translation': [round(tx, 4), round(ty, 4), round(tz, 4)]})
        root_children.append(len(out_nodes) - 1)
        if 'F' in wname: wz_front = tz
        else: wz_rear = tz
        wx_abs = max(wx_abs, abs(tx))

    out_gltf = {
        'asset': {'version': '2.0', 'generator': 'yeditepe-hq-splitter'},
        'scene': 0,
        'scenes': [{'nodes': root_children}],
        'nodes': out_nodes,
        'meshes': out_meshes,
        'materials': out_mats,
        'textures': out_texs,
        'images': out_imgs,
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
        'accessors': out_accs,
        'bufferViews': out_bvs,
        'buffers': [{'byteLength': len(out_buf)}],
    }

    j_bytes = json.dumps(out_gltf, separators=(',', ':')).encode('utf-8')
    while len(j_bytes) % 4: j_bytes += b' '
    b_bytes = pad4(bytes(out_buf))
    total = 12 + 8 + len(j_bytes) + 8 + len(b_bytes)
    out_path = os.path.join(OUT_DIR, f'{car_id}.glb')
    with open(out_path, 'wb') as f:
        f.write(struct.pack('<3I', 0x46546C67, 2, total))
        f.write(struct.pack('<2I', len(j_bytes), 0x4E4F534A))
        f.write(j_bytes)
        f.write(struct.pack('<2I', len(b_bytes), 0x004E4942))
        f.write(b_bytes)

    W = round((all_max[0] - all_min[0]) * scale, 3)
    H = round((all_max[1] - all_min[1]) * scale, 3)
    L = round((all_max[2] - all_min[2]) * scale, 3)
    R = round(wheel_raw_R * scale, 3)
    print(f"  OK {car_id:10} {len(b_bytes)//1024:4} KB | L={L:.2f} W={W:.2f} H={H:.2f} R={R:.3f} | wx={wx_abs:.3f} wz=[{wz_front:.3f},{wz_rear:.3f}]")
    return {'L': L, 'W': W, 'H': H, 'R': R, 'wx': round(wx_abs, 3), 'wz': [round(wz_front, 3), round(wz_rear, 3)]}

index = {}
print("Splitting generic_passenger_car_pack.glb into 10 HQ PBR GLBs...")
for car_id, b_idx, w_idxs, tL, brot in CARS:
    index[car_id] = build_glb(car_id, b_idx, w_idxs, tL, brot)

with open(os.path.join(OUT_DIR, 'index.json'), 'w', encoding='utf-8') as f:
    json.dump(index, f, indent=2)
print("Done! Wrote public/models/hq/index.json")
