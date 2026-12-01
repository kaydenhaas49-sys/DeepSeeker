#!/usr/bin/env python3
"""Render non-destructive review views of the DeepSeeker final cave.

Run from the DeepSeeker repository root:
  blender -b assets/environment_sources/final_cave/Cave.blend \
    --python scripts/render_final_cave_review.py

This script only adds temporary cameras/lights in memory and writes PNG review
renders. It does NOT save or modify the .blend source.
"""
from pathlib import Path
from math import radians
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "environment_sources" / "final_cave" / "review"
OUT.mkdir(parents=True, exist_ok=True)

scene = bpy.context.scene
objects = [o for o in bpy.data.objects if o.type == "MESH" and o.visible_get()]
if not objects:
    raise RuntimeError("No visible mesh objects found in the cave scene.")

corners = []
for obj in objects:
    corners.extend(obj.matrix_world @ Vector(c) for c in obj.bound_box)

mins = Vector(tuple(min(v[i] for v in corners) for i in range(3)))
maxs = Vector(tuple(max(v[i] for v in corners) for i in range(3)))
center = (mins + maxs) * 0.5
size = maxs - mins
span = max(size.x, size.y, size.z, 1.0)

print("\n========== FINAL CAVE REVIEW ==========")
print("Output:", OUT)
print("Visible mesh objects:", len(objects))
print("World bounds min:", tuple(round(v, 3) for v in mins))
print("World bounds max:", tuple(round(v, 3) for v in maxs))
print("World dimensions:", tuple(round(v, 3) for v in size))
for obj in objects:
    print(
        f" - {obj.name}: {len(obj.data.vertices):,} verts, "
        f"{len(obj.data.polygons):,} faces"
    )

# Keep all review-only objects in a dedicated temporary collection.
review_collection = bpy.data.collections.new("__CAVE_REVIEW_TEMP__")
scene.collection.children.link(review_collection)

def add_camera(name, location, target, lens=42.0, ortho_scale=None, up_axis="Y"):
    data = bpy.data.cameras.new(name)
    camera = bpy.data.objects.new(name, data)
    review_collection.objects.link(camera)
    camera.location = Vector(location)
    direction = Vector(target) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", up_axis).to_euler()
    data.lens = lens
    data.clip_start = 0.05
    data.clip_end = span * 8.0
    if ortho_scale is not None:
        data.type = "ORTHO"
        data.ortho_scale = ortho_scale
    return camera

# Temporary soft lights help the textured Eevee preview. Workbench fallback
# uses studio lighting if the machine cannot render Eevee in background mode.
def add_area(name, location, target, power, color, size_value):
    data = bpy.data.lights.new(name, type="AREA")
    data.energy = power
    data.color = color
    data.shape = "DISK"
    data.size = size_value
    light = bpy.data.objects.new(name, data)
    review_collection.objects.link(light)
    light.location = Vector(location)
    direction = Vector(target) - light.location
    light.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return light

if scene.world is None:
    scene.world = bpy.data.worlds.new("Cave Review World")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get("Background")
if bg:
    bg.inputs["Color"].default_value = (0.045, 0.055, 0.065, 1.0)
    bg.inputs["Strength"].default_value = 0.22

add_area(
    "__CAVE_REVIEW_KEY__",
    center + Vector((0.0, -size.y * 0.12, span * 0.72)),
    center,
    140000.0,
    (0.66, 0.76, 1.0),
    span * 0.62,
)
add_area(
    "__CAVE_REVIEW_FILL__",
    center + Vector((size.x * 0.95, size.y * 0.12, span * 0.42)),
    center,
    85000.0,
    (1.0, 0.78, 0.58),
    span * 0.48,
)
add_area(
    "__CAVE_REVIEW_RIM__",
    center + Vector((-size.x * 0.85, -size.y * 0.18, span * 0.38)),
    center,
    65000.0,
    (0.55, 0.68, 1.0),
    span * 0.42,
)

# Build review views. Bridge-oriented shots assume the long axis is world Y,
# matching the bridge's bounds in the current cave source.
bridge = bpy.data.objects.get("Cube.001")
if bridge:
    bridge_corners = [bridge.matrix_world @ Vector(c) for c in bridge.bound_box]
    bmin = Vector(tuple(min(v[i] for v in bridge_corners) for i in range(3)))
    bmax = Vector(tuple(max(v[i] for v in bridge_corners) for i in range(3)))
    bc = (bmin + bmax) * 0.5
    bridge_low_y, bridge_high_y = bmin.y, bmax.y
    bridge_z = bc.z
else:
    bridge_low_y, bridge_high_y = center.y - size.y * 0.25, center.y + size.y * 0.25
    bc = center.copy()
    bridge_z = center.z

views = [
    (
        "01_top_layout.png",
        add_camera(
            "__CAVE_REVIEW_TOP__",
            (center.x, center.y, maxs.z + span * 0.8),
            center,
            ortho_scale=max(size.y, size.x * 1.6) * 1.10,
            up_axis="X",
        ),
        "Top-down layout / bridge placement",
    ),
    (
        "02_axis_from_positive_y.png",
        add_camera(
            "__CAVE_REVIEW_AXIS_POS_Y__",
            (center.x + size.x * 0.12, maxs.y + span * 0.12, center.z + size.z * 0.30),
            (center.x, center.y, center.z + size.z * 0.05),
            lens=38.0,
        ),
        "Cavern length from positive Y",
    ),
    (
        "03_axis_from_negative_y.png",
        add_camera(
            "__CAVE_REVIEW_AXIS_NEG_Y__",
            (center.x - size.x * 0.10, mins.y - span * 0.12, center.z + size.z * 0.30),
            (center.x, center.y, center.z + size.z * 0.05),
            lens=38.0,
        ),
        "Cavern length from negative Y",
    ),
    (
        "04_bridge_approach.png",
        add_camera(
            "__CAVE_REVIEW_BRIDGE_APPROACH__",
            (bc.x, bridge_high_y + max(size.x * 0.55, 8.0), bridge_z + max(size.z * 0.055, 1.5)),
            (bc.x, bridge_low_y + (bridge_high_y - bridge_low_y) * 0.32, bridge_z),
            lens=52.0,
        ),
        "Bridge approach view",
    ),
]

# Render at a restrained review resolution; no project settings are saved.
scene.render.resolution_x = 1200
scene.render.resolution_y = 750
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.film_transparent = False
scene.render.filepath = str(OUT / "render.png")
scene.render.image_settings.compression = 25

try:
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    renderer = "EEVEE_NEXT"
except Exception:
    scene.render.engine = "BLENDER_WORKBENCH"
    renderer = "WORKBENCH"

# Try EEVEE first. If background OpenGL is unavailable, switch to Workbench.
def render_all():
    for filename, camera, label in views:
        scene.camera = camera
        scene.render.filepath = str(OUT / filename)
        print(f"Rendering {filename}: {label}")
        bpy.ops.render.render(write_still=True)

try:
    render_all()
except Exception as exc:
    if scene.render.engine == "BLENDER_WORKBENCH":
        raise
    print("EEVEE background render failed; retrying with Workbench:", repr(exc))
    scene.render.engine = "BLENDER_WORKBENCH"
    renderer = "WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_shadows = True
    scene.display.shading.show_cavity = True
    scene.display.shading.cavity_type = "BOTH"
    scene.display.shading.curvature_ridge_factor = 1.2
    scene.display.shading.curvature_valley_factor = 1.0
    render_all()

print("\nRenderer:", renderer)
print("Review renders written:")
for filename, _, _ in views:
    print(" -", OUT / filename)
print("\nOriginal .blend was not saved or modified.")
