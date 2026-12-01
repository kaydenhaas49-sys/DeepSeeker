"""Relink the cave's external texture references to files stored under assets/."""

from pathlib import Path
import bpy

EXPECTED_CAVE_TEXTURES = {
    "rock_cave_0026_01.jpg",
    "Most_texture_None_color.jpg",
}


def _candidate_score(path, original_path):
    """Prefer a matching old relative subfolder, then the shortest asset path."""
    parts = [
        part for part in Path(original_path.replace("\\", "/")).parts
        if part not in {"/", ".", ".."}
    ]
    hint = []
    if "Downloads" in parts:
        hint = parts[parts.index("Downloads") + 1 :]
    elif len(parts) > 1:
        hint = parts[-2:]
    relative = path.as_posix()
    suffix = "/".join(hint)
    return (0 if suffix and relative.endswith(suffix) else 1, len(relative), relative)


def relink_cave_textures(asset_root, strict=False):
    """Relink the two source images from any subfolder under assets/."""
    asset_root = Path(asset_root).resolve()
    candidates = {}
    for name in EXPECTED_CAVE_TEXTURES:
        candidates[name] = sorted(
            (path for path in asset_root.rglob(name) if path.is_file()),
            key=lambda path: (len(path.as_posix()), path.as_posix()),
        )

    missing = set()
    relinked = []
    seen = set()
    for image in bpy.data.images:
        if image.source not in {"FILE", "TILED"} or image.packed_file:
            continue
        original = image.filepath or image.name
        basename = Path(original.replace("\\", "/")).name
        if basename not in EXPECTED_CAVE_TEXTURES:
            continue
        seen.add(basename)
        options = candidates.get(basename, [])
        if not options:
            missing.add(basename)
            continue
        selected = sorted(options, key=lambda path: _candidate_score(path, original))[0]
        current = Path(bpy.path.abspath(image.filepath)).resolve() if image.filepath else None
        if current != selected.resolve():
            image.filepath = str(selected.resolve())
            image.reload()
        if image.size[0] <= 0 or image.size[1] <= 0:
            missing.add(basename)
        else:
            relinked.append((image.name, str(selected)))

    missing.update(EXPECTED_CAVE_TEXTURES - seen)
    for image_name, path in relinked:
        print("[DeepSeeker cave] Relinked", image_name, "->", path)

    if missing:
        message = (
            "Missing cave textures under assets/: "
            + ", ".join(sorted(missing))
            + ". Add the original image files using those exact filenames."
        )
        if strict:
            raise RuntimeError(message)
        print("[DeepSeeker cave] WARNING:", message)
    return sorted(missing)
