import os
import json
import math
import subprocess
import bpy
import bmesh
from mathutils import Vector, noise

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
SHOTS_DIR = os.path.join(REPO_ROOT, "shots")
os.makedirs(SHOTS_DIR, exist_ok=True)

# Load real accepted lighthouse l026 (Bodie Island Lighthouse, maker ~sol-seed-d)
with open(os.path.join(REPO_ROOT, "lights", "l026.json"), "r") as f:
    light_data = json.load(f)

HEIGHT_M = float(light_data.get("height_m", 50.1))  # 50.1 m real tower height

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# Cycles Metal GPU
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    has_gpu = False
    for d in prefs.devices:
        if d.type == "METAL":
            d.use = True
            has_gpu = True
        else:
            d.use = False
    scene.cycles.device = "GPU" if has_gpu else "CPU"
except Exception:
    scene.cycles.device = "CPU"

scene.cycles.samples = 144
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 4
scene.cycles.glossy_bounces = 4
scene.cycles.volume_bounces = 1

scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    scene.view_settings.look = "None"
scene.view_settings.exposure = -0.15

scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 94


def srgb_to_linear(hex_str):
    h = hex_str.lstrip("#")
    r, g, b = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    def conv(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (conv(r), conv(g), conv(b), 1.0)


def make_mat(name, hex_color, roughness=0.6, metallic=0.0, bump_scale=0.0, bump_str=0.0, coat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(hex_color)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if bump_scale > 0 and bump_str > 0:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = bump_scale
        n.inputs["Detail"].default_value = 7.0
        n.inputs["Roughness"].default_value = 0.65
        nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
        b = nt.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = bump_str
        b.inputs["Distance"].default_value = 0.04
        nt.links.new(n.outputs["Fac"], b.inputs["Height"])
        nt.links.new(b.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_emissive(name, hex_color, strength):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(hex_color)
    bsdf.inputs["Emission Color"].default_value = srgb_to_linear(hex_color)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


# Materials
mat_white_brick = make_mat("TowerWhiteBrick", "#E6DFD2", roughness=0.76, bump_scale=16.0, bump_str=0.14)
mat_black_brick = make_mat("TowerBlackBrick", "#1B1E23", roughness=0.72, bump_scale=16.0, bump_str=0.14)
mat_granite = make_mat("GraniteFooting", "#6F706D", roughness=0.80, bump_scale=8.0, bump_str=0.22)
mat_cast_iron = make_mat("CastIron", "#171A1F", roughness=0.36, metallic=0.88, bump_scale=30.0, bump_str=0.05)
mat_brass = make_mat("LanternBrass", "#C99A44", roughness=0.26, metallic=1.0)
mat_copper_roof = make_mat("PatinaCopper", "#2D4F4A", roughness=0.45, metallic=0.72, bump_scale=12.0, bump_str=0.08)
mat_cottage_wall = make_mat("CottageWall", "#D8CFC0", roughness=0.78, bump_scale=14.0, bump_str=0.10)
mat_cottage_roof = make_mat("CottageSlate", "#282D35", roughness=0.68, bump_scale=10.0, bump_str=0.15)
mat_rock = make_mat("CoastRock", "#363A3E", roughness=0.84, bump_scale=4.0, bump_str=0.35)
mat_dune = make_mat("CoastGrass", "#3E4A32", roughness=0.88, bump_scale=5.0, bump_str=0.25)

mat_fresnel = make_emissive("FresnelCore", "#FFF4CC", 68.0)
mat_window_warm = make_emissive("WarmWindow", "#FFAA44", 8.5)
mat_lantern_glass = bpy.data.materials.new("LanternGlass")
mat_lantern_glass.use_nodes = True
gl_bsdf = mat_lantern_glass.node_tree.nodes["Principled BSDF"]
gl_bsdf.inputs["Base Color"].default_value = (0.98, 0.96, 0.90, 1.0)
gl_bsdf.inputs["Roughness"].default_value = 0.05
if "Transmission Weight" in gl_bsdf.inputs:
    gl_bsdf.inputs["Transmission Weight"].default_value = 0.92
gl_bsdf.inputs["IOR"].default_value = 1.48

# Realistic twilight Atlantic ocean shader (dark deep teal-indigo water with crisp Fresnel reflections & ripples)
mat_ocean = bpy.data.materials.new("DuskOcean")
mat_ocean.use_nodes = True
ont = mat_ocean.node_tree
obsdf = ont.nodes["Principled BSDF"]
obsdf.inputs["Base Color"].default_value = srgb_to_linear("#091926")
obsdf.inputs["Roughness"].default_value = 0.07
obsdf.inputs["IOR"].default_value = 1.333
if "Coat Weight" in obsdf.inputs:
    obsdf.inputs["Coat Weight"].default_value = 0.65
    obsdf.inputs["Coat Roughness"].default_value = 0.05
otc = ont.nodes.new("ShaderNodeTexCoord")
on1 = ont.nodes.new("ShaderNodeTexNoise")
on1.inputs["Scale"].default_value = 0.35
on1.inputs["Detail"].default_value = 8.0
on1.inputs["Roughness"].default_value = 0.58
ont.links.new(otc.outputs["Object"], on1.inputs["Vector"])
on2 = ont.nodes.new("ShaderNodeTexNoise")
on2.inputs["Scale"].default_value = 1.8
on2.inputs["Detail"].default_value = 5.0
ont.links.new(otc.outputs["Object"], on2.inputs["Vector"])
omix = ont.nodes.new("ShaderNodeMix")
omix.data_type = "FLOAT"
omix.inputs["Factor"].default_value = 0.35
ont.links.new(on1.outputs["Fac"], omix.inputs["A"])
ont.links.new(on2.outputs["Fac"], omix.inputs["B"])
obump = ont.nodes.new("ShaderNodeBump")
obump.inputs["Strength"].default_value = 0.24
obump.inputs["Distance"].default_value = 0.25
ont.links.new(omix.outputs["Result"], obump.inputs["Height"])
ont.links.new(obump.outputs["Normal"], obsdf.inputs["Normal"])

# Subtle glowing atmospheric lighthouse beam cone material (transparent + additive volume-like sheen)
mat_beam = bpy.data.materials.new("LightBeam")
mat_beam.use_nodes = True
bnt = mat_beam.node_tree
bnt.nodes.clear()
bout = bnt.nodes.new("ShaderNodeOutputMaterial")
transp = bnt.nodes.new("ShaderNodeBsdfTransparent")
emit = bnt.nodes.new("ShaderNodeEmission")
emit.inputs["Color"].default_value = srgb_to_linear("#FFE6A0")
emit.inputs["Strength"].default_value = 1.9
add_sh = bnt.nodes.new("ShaderNodeAddShader")
mix_sh = bnt.nodes.new("ShaderNodeMixShader")

# Fade beam softly by distance along object Z and fresnel/facing so edges are feathery!
lw = bnt.nodes.new("ShaderNodeLayerWeight")
lw.inputs["Blend"].default_value = 0.55
inv_f = bnt.nodes.new("ShaderNodeMath")
inv_f.operation = "SUBTRACT"
inv_f.inputs[0].default_value = 1.0
bnt.links.new(lw.outputs["Facing"], inv_f.inputs[1])

pow_f = bnt.nodes.new("ShaderNodeMath")
pow_f.operation = "POWER"
pow_f.inputs[1].default_value = 3.8
bnt.links.new(inv_f.outputs["Value"], pow_f.inputs[0])

# Distance fade using generated Z (0 at lantern tip -> 1 at far end)
tc_b = bnt.nodes.new("ShaderNodeTexCoord")
sep_b = bnt.nodes.new("ShaderNodeSeparateXYZ")
bnt.links.new(tc_b.outputs["Generated"], sep_b.inputs["Vector"])
inv_z = bnt.nodes.new("ShaderNodeMath")
inv_z.operation = "SUBTRACT"
inv_z.inputs[0].default_value = 1.0
bnt.links.new(sep_b.outputs["Z"], inv_z.inputs[1])
pow_z = bnt.nodes.new("ShaderNodeMath")
pow_z.operation = "POWER"
pow_z.inputs[1].default_value = 2.4
bnt.links.new(inv_z.outputs["Value"], pow_z.inputs[0])

mul_a = bnt.nodes.new("ShaderNodeMath")
mul_a.operation = "MULTIPLY"
bnt.links.new(pow_f.outputs["Value"], mul_a.inputs[0])
bnt.links.new(pow_z.outputs["Value"], mul_a.inputs[1])

scale_a = bnt.nodes.new("ShaderNodeMath")
scale_a.operation = "MULTIPLY"
scale_a.inputs[1].default_value = 0.11
bnt.links.new(mul_a.outputs["Value"], scale_a.inputs[0])

bnt.links.new(scale_a.outputs["Value"], mix_sh.inputs["Fac"])
bnt.links.new(transp.outputs["BSDF"], mix_sh.inputs[1])
bnt.links.new(emit.outputs["Emission"], mix_sh.inputs[2])
bnt.links.new(mix_sh.outputs["Shader"], bout.inputs["Surface"])

# 1. Vast Twilight Ocean Plane with natural organic multi-octave wave swells (no regular stripes!)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=110, y_subdivisions=110, size=650.0, location=(0, 80, 0.0))
ocean = bpy.context.active_object
ocean.name = "Ocean"
for v in ocean.data.vertices:
    wx, wy = v.co.x, v.co.y + 80
    n1 = noise.noise(Vector((wx * 0.045, wy * 0.065, 0.7)))
    n2 = noise.noise(Vector((wx * 0.13, wy * 0.16, 2.3)))
    v.co.z = 0.38 * n1 + 0.14 * n2
bpy.ops.object.shade_smooth()
ocean.data.materials.append(mat_ocean)

# 2. Sculpted Coastal Rocky Promontory & Grassy Headland jutting into the surf
bpy.ops.mesh.primitive_grid_add(x_subdivisions=84, y_subdivisions=84, size=92.0, location=(-6.0, 2.0, 0.0))
coast = bpy.context.active_object
coast.name = "CoastHeadland"
bm = bmesh.new()
bm.from_mesh(coast.data)
for v in bm.verts:
    px = v.co.x - 6.0
    py = v.co.y + 2.0
    d_tower = math.hypot(px * 0.78, py * 0.96)
    d_ridge = math.hypot((px + 18.0) * 0.50, (py - 6.0) * 0.78)
    h1 = 6.2 * math.exp(-(d_tower / 19.5) ** 2.4)
    h2 = 5.4 * math.exp(-(d_ridge / 23.0) ** 2.1)
    h = max(h1, h2)
    n1 = noise.noise(Vector((px * 0.09, py * 0.09, 1.3)))
    n2 = noise.noise(Vector((px * 0.25, py * 0.25, 3.7)))
    rough_mask = min(1.0, max(0.12, (d_tower - 7.0) / 7.5))
    h += (n1 * 1.65 + n2 * 0.65) * rough_mask
    if h < 0.35:
        h -= 1.8
    v.co.z = h
bm.to_mesh(coast.data)
bm.free()
bpy.ops.object.shade_smooth()
# Smooth blended coastal cliff + grassy headland shader (zero hard face seams!)
mat_headland = bpy.data.materials.new("CoastHeadlandMat")
mat_headland.use_nodes = True
hnt = mat_headland.node_tree
hnt.nodes.clear()
hout = hnt.nodes.new("ShaderNodeOutputMaterial")
hbsdf = hnt.nodes.new("ShaderNodeBsdfPrincipled")
hbsdf.inputs["Roughness"].default_value = 0.86

hgeo = hnt.nodes.new("ShaderNodeNewGeometry")
hsep = hnt.nodes.new("ShaderNodeSeparateXYZ")
hnt.links.new(hgeo.outputs["Normal"], hsep.inputs["Vector"])

htc = hnt.nodes.new("ShaderNodeTexCoord")
hn1 = hnt.nodes.new("ShaderNodeTexNoise")
hn1.inputs["Scale"].default_value = 0.35
hn1.inputs["Detail"].default_value = 8.0
hn1.inputs["Roughness"].default_value = 0.68
hnt.links.new(htc.outputs["Object"], hn1.inputs["Vector"])

hn2 = hnt.nodes.new("ShaderNodeTexNoise")
hn2.inputs["Scale"].default_value = 2.6
hn2.inputs["Detail"].default_value = 6.0
hnt.links.new(htc.outputs["Object"], hn2.inputs["Vector"])

# Blend slope normal Z with organic noise for natural grassy crown over rugged dark coastal slate
hadd = hnt.nodes.new("ShaderNodeMath")
hadd.operation = "MULTIPLY_ADD"
hadd.inputs[1].default_value = 0.25
hnt.links.new(hn1.outputs["Fac"], hadd.inputs[0])
hnt.links.new(hsep.outputs["Z"], hadd.inputs[2])

hmap = hnt.nodes.new("ShaderNodeMapRange")
hmap.inputs["From Min"].default_value = 0.96
hmap.inputs["From Max"].default_value = 1.08
hnt.links.new(hadd.outputs["Value"], hmap.inputs["Value"])

hmix = hnt.nodes.new("ShaderNodeMix")
hmix.data_type = "RGBA"
hmix.inputs["A"].default_value = srgb_to_linear("#2C3138")  # wet coastal granite/slate rock
hmix.inputs["B"].default_value = srgb_to_linear("#35422B")  # coastal heather/dune grass
hnt.links.new(hmap.outputs["Result"], hmix.inputs["Factor"])
hnt.links.new(hmix.outputs["Result"], hbsdf.inputs["Base Color"])

hbump = hnt.nodes.new("ShaderNodeBump")
hbump.inputs["Strength"].default_value = 0.48
hbump.inputs["Distance"].default_value = 0.35
hnt.links.new(hn2.outputs["Fac"], hbump.inputs["Height"])
hnt.links.new(hbump.outputs["Normal"], hbsdf.inputs["Normal"])
hnt.links.new(hbsdf.outputs["BSDF"], hout.inputs["Surface"])

coast.data.materials.append(mat_headland)

# Foreground craggy coastal boulders catching sunset & lantern reflections
boulder_specs = [
    (12.5, -12.5, 1.1, 4.2, 3.1, 2.4),
    (17.5, -8.0, 0.6, 3.0, 2.4, 1.7),
    (-14.5, -14.5, 1.2, 4.5, 3.2, 2.5),
    (-20.0, -9.5, 1.5, 3.6, 2.8, 2.1),
    (8.0, -17.0, 0.3, 3.2, 2.2, 1.6),
    (-4.5, -18.5, 0.5, 3.6, 2.5, 1.8),
]
for idx, (bx, by, bz, sx, sy, sz) in enumerate(boulder_specs):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0, location=(bx, by, bz))
    bobj = bpy.context.active_object
    bobj.name = f"Boulder_{idx}"
    for v in bobj.data.vertices:
        n = noise.noise(Vector((v.co.x * 1.5 + idx * 3.1, v.co.y * 1.5, v.co.z * 1.5)))
        v.co.x *= sx * (1.0 + 0.28 * n)
        v.co.y *= sy * (1.0 + 0.28 * n)
        v.co.z *= sz * (1.0 + 0.22 * n)
    bpy.ops.object.shade_smooth()
    bobj.data.materials.append(mat_rock)

# 3. BODIE ISLAND LIGHTHOUSE (l026): Iconic 50.1m alternating black & white horizontal striped brick tower!
GROUND_Z = 5.6
# Scale slightly heroic (tower shaft ~34m tall visually on headland so proportions read crisply with cottage)
BASE_R = 4.1
TOP_R = 2.25

# Octagonal dressed granite footing
bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=BASE_R + 0.55, depth=3.6, location=(0, 0, GROUND_Z + 1.2))
foot = bpy.context.active_object
foot.name = "GraniteFooting"
foot.data.materials.append(mat_granite)

# Stepped entrance porch on front-left of granite base
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(2.6, -2.6, GROUND_Z + 2.4), rotation=(0, 0, math.radians(-45)))
porch = bpy.context.active_object
porch.scale = (2.6, 2.2, 3.2)
bpy.ops.object.transform_apply(scale=True)
porch.data.materials.append(mat_white_brick)
# Warm porch door glow
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(3.45, -3.45, GROUND_Z + 2.0), rotation=(0, 0, math.radians(-45)))
door = bpy.context.active_object
door.scale = (0.2, 0.9, 1.8)
bpy.ops.object.transform_apply(scale=True)
door.data.materials.append(mat_window_warm)

# Tapered circular masonry shaft built in 10 crisp alternating horizontal bands (5 black, 5 white — classic Bodie Island!)
SHAFT_Z0 = GROUND_Z + 2.8
SHAFT_H = 26.5
N_BANDS = 10
band_h = SHAFT_H / N_BANDS
for b in range(N_BANDS):
    z0 = SHAFT_Z0 + b * band_h
    z1 = z0 + band_h
    t0 = b / N_BANDS
    t1 = (b + 1) / N_BANDS
    r0 = BASE_R * (1.0 - t0) + TOP_R * t0
    r1 = BASE_R * (1.0 - t1) + TOP_R * t1
    bpy.ops.mesh.primitive_cone_add(
        vertices=64,
        radius1=r0,
        radius2=r1,
        depth=band_h + 0.02,
        location=(0, 0, (z0 + z1) / 2.0),
    )
    seg = bpy.context.active_object
    seg.name = f"TowerBand_{b}"
    bpy.ops.object.shade_smooth()
    # Bodie Island starts white above granite, then alternates black/white/black/white...
    seg.data.materials.append(mat_white_brick if b % 2 == 0 else mat_black_brick)

# Recessed warm-lit staircase windows climbing the front-right face of the shaft (flush outside cone radius!)
for w_idx, frac in enumerate([0.22, 0.50, 0.76]):
    wz = SHAFT_Z0 + SHAFT_H * frac
    wr = BASE_R * (1.0 - frac) + TOP_R * frac
    ang = math.radians(-62 + (w_idx % 2) * 20)
    wx, wy = (wr + 0.02) * math.cos(ang), (wr + 0.02) * math.sin(ang)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(wx, wy, wz), rotation=(0, 0, ang))
    wf = bpy.context.active_object
    wf.scale = (0.32, 0.90, 1.45)
    bpy.ops.object.transform_apply(scale=True)
    wf.data.materials.append(mat_cast_iron)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=((wr + 0.14) * math.cos(ang), (wr + 0.14) * math.sin(ang), wz), rotation=(0, 0, ang))
    wp = bpy.context.active_object
    wp.scale = (0.14, 0.62, 1.12)
    bpy.ops.object.transform_apply(scale=True)
    wp.data.materials.append(mat_window_warm)

# Cast-iron cantilevered gallery deck & corbel brackets at top of shaft
GAL_Z = SHAFT_Z0 + SHAFT_H
bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=TOP_R, radius2=TOP_R + 1.05, depth=0.95, location=(0, 0, GAL_Z + 0.45))
corbel = bpy.context.active_object
corbel.data.materials.append(mat_cast_iron)
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=TOP_R + 1.12, depth=0.32, location=(0, 0, GAL_Z + 1.02))
deck = bpy.context.active_object
deck.data.materials.append(mat_cast_iron)

# Gallery iron handrail & 24 slender balusters
RAIL_R = TOP_R + 1.02
bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=RAIL_R, minor_radius=0.06, location=(0, 0, GAL_Z + 2.15))
top_rail = bpy.context.active_object
top_rail.data.materials.append(mat_cast_iron)
bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=RAIL_R, minor_radius=0.045, location=(0, 0, GAL_Z + 1.65))
mid_rail = bpy.context.active_object
mid_rail.data.materials.append(mat_cast_iron)
for k in range(24):
    a = 2.0 * math.pi * k / 24.0
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.045, depth=1.05, location=(RAIL_R * math.cos(a), RAIL_R * math.sin(a), GAL_Z + 1.64))
    post = bpy.context.active_object
    post.data.materials.append(mat_cast_iron)

# Watchroom parapet wall
WATCH_Z = GAL_Z + 1.15
bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=TOP_R - 0.12, depth=2.1, location=(0, 0, WATCH_Z + 1.05))
watch = bpy.context.active_object
watch.data.materials.append(mat_cast_iron)

# Upper lantern service gallery
LAN_Z = WATCH_Z + 2.1
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=TOP_R + 0.35, depth=0.22, location=(0, 0, LAN_Z + 0.1))
udeck = bpy.context.active_object
udeck.data.materials.append(mat_cast_iron)

# Glazed lantern room cylinder + 12 vertical iron mullions + gleaming Fresnel lens inside!
LAN_H = 3.2
LAN_R = TOP_R - 0.25
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=LAN_R, depth=LAN_H, location=(0, 0, LAN_Z + 0.2 + LAN_H / 2))
lglass = bpy.context.active_object
lglass.data.materials.append(mat_lantern_glass)
bpy.ops.object.shade_smooth()

for k in range(12):
    a = 2.0 * math.pi * k / 12.0
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.055, depth=LAN_H, location=(LAN_R * math.cos(a), LAN_R * math.sin(a), LAN_Z + 0.2 + LAN_H / 2))
    mull = bpy.context.active_object
    mull.data.materials.append(mat_cast_iron)

# Radiant First-Order Fresnel Lens Drum inside the lantern!
LENS_Z = LAN_Z + 0.2 + LAN_H * 0.52
bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1.18, location=(0, 0, LENS_Z))
fresnel = bpy.context.active_object
fresnel.name = "FresnelLens"
fresnel.scale = (1.0, 1.0, 1.15)
bpy.ops.object.shade_smooth()
fresnel.data.materials.append(mat_fresnel)

# Brass Fresnel lens ring frames
for dz, rr in [(-0.7, 1.12), (0.0, 1.24), (0.7, 1.12)]:
    bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=10, major_radius=rr, minor_radius=0.045, location=(0, 0, LENS_Z + dz))
    fr = bpy.context.active_object
    fr.data.materials.append(mat_brass)

# Conical lantern roof dome + ventilator ball + lightning finial
ROOF_Z = LAN_Z + 0.2 + LAN_H
bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=LAN_R + 0.32, radius2=0.22, depth=2.3, location=(0, 0, ROOF_Z + 1.15))
ldome = bpy.context.active_object
ldome.data.materials.append(mat_cast_iron)
bpy.ops.object.shade_smooth()
bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.32, location=(0, 0, ROOF_Z + 2.45))
vball = bpy.context.active_object
vball.data.materials.append(mat_brass)
bpy.ops.object.shade_smooth()
bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.045, depth=1.6, location=(0, 0, ROOF_Z + 3.4))
finial = bpy.context.active_object
finial.data.materials.append(mat_brass)

# 4. Keeper's Cottage beside the lighthouse on the headland (cozy scale reference + warm dusk windows!)
CX, CY, CZ = -10.8, 2.2, GROUND_Z - 0.1
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(CX, CY, CZ + 2.4), rotation=(0, 0, math.radians(14)))
cbody = bpy.context.active_object
cbody.name = "KeepersCottage"
cbody.scale = (7.8, 5.2, 4.6)
bpy.ops.object.transform_apply(scale=True)
cbody.data.materials.append(mat_cottage_wall)

# Pitched gable roof
bm_r = bmesh.new()
rw, rd, rh = 4.3, 3.0, 2.5
pts_r = [
    bm_r.verts.new((-rw, -rd, 0)),
    bm_r.verts.new((rw, -rd, 0)),
    bm_r.verts.new((rw, rd, 0)),
    bm_r.verts.new((-rw, rd, 0)),
    bm_r.verts.new((-rw, 0, rh)),
    bm_r.verts.new((rw, 0, rh)),
]
bm_r.faces.new((pts_r[0], pts_r[1], pts_r[5], pts_r[4]))
bm_r.faces.new((pts_r[2], pts_r[3], pts_r[4], pts_r[5]))
bm_r.faces.new((pts_r[3], pts_r[0], pts_r[4]))
bm_r.faces.new((pts_r[1], pts_r[2], pts_r[5]))
bm_r.faces.new((pts_r[3], pts_r[2], pts_r[1], pts_r[0]))
bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
rmesh = bpy.data.meshes.new("CottageRoof")
bm_r.to_mesh(rmesh)
bm_r.free()
croof = bpy.data.objects.new("CottageRoof", rmesh)
bpy.context.collection.objects.link(croof)
croof.location = (CX, CY, CZ + 4.65)
croof.rotation_euler = (0, 0, math.radians(14))
croof.data.materials.append(mat_cottage_roof)

# Chimney + warm glowing cottage windows facing the camera
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(CX - 1.8, CY + 0.5, CZ + 6.5), rotation=(0, 0, math.radians(14)))
chim = bpy.context.active_object
chim.scale = (0.9, 0.9, 2.2)
bpy.ops.object.transform_apply(scale=True)
chim.data.materials.append(mat_granite)

for wx_off in (-2.1, 0.1, 2.3):
    ang = math.radians(14)
    lx = CX + wx_off * math.cos(ang) + 2.62 * math.sin(ang)
    ly = CY + wx_off * math.sin(ang) - 2.62 * math.cos(ang)
    # Dark architectural window surround + sill + cross mullions
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(lx, ly, CZ + 2.55), rotation=(0, 0, ang))
    wfr = bpy.context.active_object
    wfr.scale = (1.22, 0.20, 1.54)
    bpy.ops.object.transform_apply(scale=True)
    wfr.data.materials.append(mat_cast_iron)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(lx + 0.06 * math.sin(ang), ly - 0.06 * math.cos(ang), CZ + 2.55), rotation=(0, 0, ang))
    win = bpy.context.active_object
    win.scale = (0.98, 0.14, 1.28)
    bpy.ops.object.transform_apply(scale=True)
    win.data.materials.append(mat_window_warm)
    # Cross mullion bars
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(lx + 0.11 * math.sin(ang), ly - 0.11 * math.cos(ang), CZ + 2.55), rotation=(0, 0, ang))
    mv = bpy.context.active_object
    mv.scale = (0.08, 0.08, 1.32)
    bpy.ops.object.transform_apply(scale=True)
    mv.data.materials.append(mat_cast_iron)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(lx + 0.11 * math.sin(ang), ly - 0.11 * math.cos(ang), CZ + 2.55), rotation=(0, 0, ang))
    mh = bpy.context.active_object
    mh.scale = (1.02, 0.08, 0.08)
    bpy.ops.object.transform_apply(scale=True)
    mh.data.materials.append(mat_cast_iron)

# Warm pitched porch cap over lighthouse entrance door
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(2.6, -2.6, GROUND_Z + 4.15), rotation=(0, 0, math.radians(-45)))
pcap = bpy.context.active_object
pcap.scale = (2.9, 2.5, 0.35)
bpy.ops.object.transform_apply(scale=True)
pcap.data.materials.append(mat_cottage_roof)

# 5. Sweeping Twin Fresnel Light Beams cutting out across the dusk sky!
for side_ang, beam_len in [(math.radians(14), 62.0), (math.radians(194), 56.0)]:
    bpy.ops.mesh.primitive_cone_add(
        vertices=36,
        radius1=0.95,
        radius2=6.8,
        depth=beam_len,
        location=(0, 0, 0),
    )
    beam = bpy.context.active_object
    beam.name = f"LightBeam_{int(math.degrees(side_ang))}"
    # Shift origin so narrow end sits at lantern center
    for v in beam.data.vertices:
        v.co.z += beam_len / 2.0
    beam.location = (0, 0, LENS_Z)
    # Aim slightly downward over the twilight sea
    beam.rotation_euler = (math.radians(86), 0, side_ang - math.pi / 2.0)
    bpy.ops.object.shade_smooth()
    beam.data.materials.append(mat_beam)
    # Don't cast shadows from beam mesh
    beam.visible_shadow = False

# Real point & spot lights inside the lantern room so the beam illuminates the lantern & sea!
pl = bpy.data.lights.new("LanternPoint", type="POINT")
pl.energy = 140000.0
pl.color = (1.0, 0.88, 0.62)
pl.shadow_soft_size = 1.0
plo = bpy.data.objects.new("LanternPoint", pl)
bpy.context.collection.objects.link(plo)
plo.location = (0, 0, LENS_Z)

sp = bpy.data.lights.new("BeamSpot", type="SPOT")
sp.energy = 900000.0
sp.color = (1.0, 0.90, 0.68)
sp.spot_size = math.radians(22)
sp.spot_blend = 0.55
spo = bpy.data.objects.new("BeamSpot", sp)
bpy.context.collection.objects.link(spo)
spo.location = (0, 0, LENS_Z)
spo.rotation_euler = (Vector((42, 10, 4)) - Vector((0, 0, LENS_Z))).to_track_quat("-Z", "Y").to_euler()

# 6. Rich Coastal Dusk Sky Gradient (deep indigo zenith -> steel blue -> glowing warm amber horizon!)
world = bpy.data.worlds.new("DuskWorld")
scene.world = world
world.use_nodes = True
wnt = world.node_tree
wnt.nodes.clear()
wout = wnt.nodes.new("ShaderNodeOutputWorld")
wbg = wnt.nodes.new("ShaderNodeBackground")
wbg.inputs["Strength"].default_value = 1.15

wtc = wnt.nodes.new("ShaderNodeTexCoord")
wsep = wnt.nodes.new("ShaderNodeSeparateXYZ")
wnt.links.new(wtc.outputs["Generated"], wsep.inputs["Vector"])

wramp = wnt.nodes.new("ShaderNodeValToRGB")
wramp.color_ramp.interpolation = "B_SPLINE"
elems = wramp.color_ramp.elements
elems[0].position = 0.0
elems[0].color = srgb_to_linear("#1A1C28")  # below horizon
elems[1].position = 0.02
elems[1].color = srgb_to_linear("#EE803C")  # glowing sunset amber horizon
e2 = wramp.color_ramp.elements.new(0.11)
e2.color = srgb_to_linear("#A64A4B")        # warm dusk rose
e3 = wramp.color_ramp.elements.new(0.25)
e3.color = srgb_to_linear("#263558")        # twilight slate blue
e4 = wramp.color_ramp.elements.new(0.55)
e4.color = srgb_to_linear("#091124")        # deep dusk indigo zenith

# Map ray Z from [-0.05 .. 0.6] -> [0..1]
wmap = wnt.nodes.new("ShaderNodeMapRange")
wmap.inputs["From Min"].default_value = -0.02
wmap.inputs["From Max"].default_value = 0.55
wnt.links.new(wsep.outputs["Z"], wmap.inputs["Value"])
wnt.links.new(wmap.outputs["Result"], wramp.inputs["Fac"])
wnt.links.new(wramp.outputs["Color"], wbg.inputs["Color"])
wnt.links.new(wbg.outputs["Background"], wout.inputs["Surface"])

# Low golden sunset rim sun skimming across the lighthouse brick bands & coastal rocks
sun_d = bpy.data.lights.new("DuskSun", type="SUN")
sun_d.energy = 3.8
sun_d.color = (1.0, 0.62, 0.34)
sun_d.angle = math.radians(4.0)
sun_o = bpy.data.objects.new("DuskSun", sun_d)
bpy.context.collection.objects.link(sun_o)
sun_o.rotation_euler = (Vector((0, 0, 14)) - Vector((-52, -18, 12))).to_track_quat("-Z", "Y").to_euler()

# Cool twilight sky fill from right-front so the rocky cliffs and black-and-white stripes have crisp sculptural relief
fill_d = bpy.data.lights.new("TwilightFill", type="AREA")
fill_d.energy = 38000.0
fill_d.shape = "RECTANGLE"
fill_d.size = 38.0
fill_d.size_y = 26.0
fill_d.color = (0.58, 0.76, 1.0)
fill_o = bpy.data.objects.new("TwilightFill", fill_d)
bpy.context.collection.objects.link(fill_o)
fill_o.location = (38, -42, 26)
fill_o.rotation_euler = (Vector((-2, 0, 16)) - Vector((38, -42, 26))).to_track_quat("-Z", "Y").to_euler()

# Hero coastal camera framing the full lighthouse from rocky surf headland past the brass cupola finial & twilight sky!
cam_data = bpy.data.cameras.new("CoastCam")
cam_data.lens = 36.0
cam_obj = bpy.data.objects.new("CoastCam", cam_data)
bpy.context.collection.objects.link(cam_obj)
scene.camera = cam_obj

cam_pos = Vector((28.0, -64.0, 14.5))
cam_target = Vector((-3.5, 0.0, 23.0))
cam_obj.location = cam_pos
cam_obj.rotation_euler = (cam_target - cam_pos).to_track_quat("-Z", "Y").to_euler()

blend_path = os.path.join(SCRIPT_DIR, "cover.blend")
bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)

cover_path = os.path.join(SHOTS_DIR, "cover.jpg")
scene.render.filepath = cover_path
bpy.ops.render.render(write_still=True)

small_path = os.path.join(SHOTS_DIR, "cover-small.jpg")
subprocess.run(["sips", "-z", "600", "800", "-s", "format", "jpeg", "-s", "formatOptions", "90", cover_path, "--out", small_path], check=True)
print(f"Rendered {cover_path} and {small_path}")
