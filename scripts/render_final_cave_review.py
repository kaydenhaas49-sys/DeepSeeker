#!/usr/bin/env python3
"""Render non-destructive, material-aware review views of the DeepSeeker FBX cave.

Run from the DeepSeeker repository root:
  blender -b --factory-startup --python scripts/render_final_cave_review.py

The FBX is imported into a temporary Blender session. Review-only cameras and
lights are created in memory; the source FBX is never modified. Cycles CPU is
used so the review works without a GPU.
"""
from pathlib import Path
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets" / "environment_sources" / "final_cave" / "cave.fbx"
OUT = ROOT / "assets" / "environment_sources" / "final_cave" / "review"
OUT.mkdir(parents=True, exist_ok=True)

if not SOURCE.is_file() or SOURCE.stat().st_size == 0:
    raise RuntimeError("The uploaded cave.fbx source is missing or empty.")

bpy.ops.import_scene.fbx(filepath=str(SOURCE))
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

print("\n========== FINAL CAVE FBX REVIEW ==========")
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

# Audit authored structural meshes separately from instanced rock/spike details.
# This is diagnostic only; the runtime never uses these names.
for obj in sorted((item for item in objects if "|Dupli|" not in item.name), key=lambda item: item.name):
    world_corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    obj_min = Vector(tuple(min(v[i] for v in world_corners) for i in range(3)))
    obj_max = Vector(tuple(max(v[i] for v in world_corners) for i in range(3)))
    normal_matrix = obj.matrix_world.to_3x3().inverted().transposed()
    horizontal_faces = []
    for poly in obj.data.polygons:
        normal = (normal_matrix @ poly.normal).normalized()
        if abs(normal.z) < 0.90:
            continue
        center_world = obj.matrix_world @ poly.center
        horizontal_faces.append((center_world, poly.area, normal.z))
    upward = [face for face in horizontal_faces if face[2] > 0]
    upward.sort(key=lambda face: face[1], reverse=True)
    print("STRUCTURAL_MESH_AUDIT", {
        "name": obj.name,
        "vertices": len(obj.data.vertices),
        "faces": len(obj.data.polygons),
        "bounds_min": tuple(round(v, 3) for v in obj_min),
        "bounds_max": tuple(round(v, 3) for v in obj_max),
        "dimensions": tuple(round(obj_max[i] - obj_min[i], 3) for i in range(3)),
        "horizontal_face_count": len(horizontal_faces),
        "upward_horizontal_face_count": len(upward),
        "largest_upward_faces": [
            {"center": tuple(round(v, 3) for v in face[0]), "local_area": round(face[1], 3)}
            for face in upward[:8]
        ],
    })

# Record image dependencies. A .blend can reference textures outside the repo;
# packed images remain available when the file is opened elsewhere.
audit_path = OUT / "texture_audit.txt"
audit_lines = []
for image in bpy.data.images:
    if image.source not in {"FILE", "TILED"}:
        continue
    packed = bool(image.packed_file)
    resolved = Path(bpy.path.abspath(image.filepath)) if image.filepath else None
    exists = bool(resolved and resolved.exists())
    status = "PACKED" if packed else ("EXISTS" if exists else "MISSING")
    audit_lines.append(
        f"{status}\t{image.name}\t{image.size[0]}x{image.size[1]}\t"
        f"{image.filepath}\t{resolved if resolved else ''}"
    )
audit_path.write_text("\n".join(audit_lines) + "\n", encoding="utf-8")
print("Texture audit:", audit_path)
for line in audit_lines:
    print("TEXTURE", line)

# Review-only collection: none of these objects are saved to the source file.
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

# The FBX does not have a reliable named bridge node. Centre these review
# views on the imported cave bounds instead of looking up an exporter label.
focus = center.copy()
focus_low_y = center.y - size.y * 0.25
focus_high_y = center.y + size.y * 0.25
focus_z = center.z

# The top-down view uses a portrait frame to fit the cave's unusually long axis.
top_aspect = 960 / 1800
top_scale = max(size.x, size.y * top_aspect) * 1.10
views = [
    (
        "01_top_layout.png",
        add_camera(
            "__CAVE_REVIEW_TOP__",
            (center.x, center.y, maxs.z + span * 0.8),
            center,
            ortho_scale=top_scale,
            up_axis="X",
        ),
        "Top-down cavern layout",
        960,
        1800,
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
        1200,
        750,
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
        1200,
        750,
    ),
    (
        "04_cave_approach.png",
        add_camera(
            "__CAVE_REVIEW_BRIDGE_APPROACH__",
            (focus.x, focus_high_y + max(size.x * 0.55, 8.0), focus_z + max(size.z * 0.055, 1.5)),
            (focus.x, focus_low_y + (focus_high_y - focus_low_y) * 0.32, focus_z),
            lens=52.0,
        ),
        "Cave approach view",
        1200,
        750,
    ),
    (
        "05_cave_side.png",
        add_camera(
            "__CAVE_REVIEW_BRIDGE_SIDE__",
            (focus.x + max(size.x * 1.35, 30.0), focus.y, focus_z + max(size.z * 0.22, 8.0)),
            (focus.x, focus.y, focus_z),
            lens=42.0,
        ),
        "Cave side elevation",
        1200,
        750,
    ),
]

# Cycles CPU renders actual materials and packed textures without a GPU/OpenGL
# context. Keep the sampling budget modest for diagnostic images.
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    pass

scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.compression = 25
scene.render.film_transparent = False

for filename, camera, label, width, height in views:
    scene.camera = camera
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.filepath = str(OUT / filename)
    print(f"Rendering {filename}: {label}")
    bpy.ops.render.render(write_still=True)

print("\nRenderer: CYCLES CPU")
print("Review renders written:")
for filename, _, _, _, _ in views:
    print(" -", OUT / filename)
print("Texture audit:", audit_path)
print("\nOriginal FBX was not modified.")
