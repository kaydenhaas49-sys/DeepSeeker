"""Export the Blender cave to the browser-ready GLB used by the test map.

The source .blend is opened by Blender in background mode. This script only
relinks image paths in memory and writes Cave.glb; it never saves Cave.blend.
"""

from pathlib import Path
import sys
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cave_texture_utils import relink_cave_textures

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
SOURCE = ASSETS / "environment_sources" / "final_cave" / "Cave.blend"
OUTPUT = ASSETS / "environment_sources" / "final_cave" / "Cave.glb"

if not bpy.data.filepath:
    raise RuntimeError("Open Cave.blend before running the cave exporter.")
if not SOURCE.exists():
    raise RuntimeError("Cave.blend is missing from the checked-out Git LFS assets.")

relink_cave_textures(ASSETS, strict=True)
OUTPUT.parent.mkdir(parents=True, exist_ok=True)

# Export a self-contained binary glTF. Blender's exporter converts its Z-up
# scene into glTF's Y-up convention and embeds the referenced image files.
result = bpy.ops.export_scene.gltf(
    filepath=str(OUTPUT),
    export_format="GLB",
    use_selection=False,
    export_apply=True,
    export_materials="EXPORT",
    export_image_format="AUTO",
    export_yup=True,
    export_cameras=False,
    export_lights=False,
    export_animations=False,
    export_skins=False,
    export_morph=False,
    export_texcoords=True,
    export_normals=True,
    export_tangents=False,
    export_draco_mesh_compression_enable=False,
)
if "FINISHED" not in result or not OUTPUT.exists() or OUTPUT.stat().st_size == 0:
    raise RuntimeError("Blender did not produce the browser-ready cave GLB.")

print("[DeepSeeker cave] Exported", OUTPUT, "bytes:", OUTPUT.stat().st_size)
print("[DeepSeeker cave] Source .blend was not modified.")
