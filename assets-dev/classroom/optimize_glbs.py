import io
import json
import os
import shutil
import struct
from PIL import Image

CLASSROOM_DIR = r"d:\Game\SPLIT\public\models\classroom"
HANDS_DIR = r"d:\Game\SPLIT\public\models\hands"
BACKUP_CLASSROOM = r"d:\Game\SPLIT\assets-dev\classroom\backup-uncompressed"
BACKUP_HANDS = r"d:\Game\SPLIT\assets-dev\hands\backup-uncompressed"


def optimize_glb(src_path, max_dim=1024, jpeg_quality=86):
    raw = open(src_path, "rb").read()
    magic, version, total_len = struct.unpack("<III", raw[:12])
    assert magic == 0x46546C67 and version == 2

    json_len, json_type = struct.unpack("<II", raw[12:20])
    assert json_type == 0x4E4F534A
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))

    bin_offset = 20 + json_len
    bin_len, bin_type = struct.unpack("<II", raw[bin_offset : bin_offset + 8])
    assert bin_type == 0x004E4942
    bin_data = raw[bin_offset + 8 : bin_offset + 8 + bin_len]

    images = gltf.get("images", [])
    if not images:
        return

    buffer_views = gltf.get("bufferViews", [])
    image_bv_indices = {img["bufferView"] for img in images if "bufferView" in img}

    # Rebuild binary buffer, re-encoding image bufferViews in-place
    new_bin = bytearray()
    bv_remap = {}

    for idx, bv in enumerate(buffer_views):
        b_off = bv.get("byteOffset", 0)
        b_len = bv["byteLength"]
        chunk = bin_data[b_off : b_off + b_len]

        if idx in image_bv_indices:
            img_meta = next(im for im in images if im.get("bufferView") == idx)
            im_name = img_meta.get("name", "")
            pil_img = Image.open(io.BytesIO(chunk))
            has_alpha = pil_img.mode in ("RGBA", "LA") and (
                pil_img.mode == "RGBA" and pil_img.getchannel("A").getextrema()[0] < 250
            )
            # Resize if larger than max_dim (keep chalkboard at up to 2048x1024)
            cap = 2048 if "chalkboard" in im_name.lower() else max_dim
            if max(pil_img.size) > cap:
                pil_img.thumbnail((cap, cap), Image.Resampling.LANCZOS)

            buf = io.BytesIO()
            if has_alpha:
                pil_img.save(buf, format="PNG", optimize=True)
                img_meta["mimeType"] = "image/png"
            else:
                pil_img.convert("RGB").save(buf, format="JPEG", quality=jpeg_quality, optimize=True)
                img_meta["mimeType"] = "image/jpeg"
            chunk = buf.getvalue()

        # 4-byte align
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        new_off = len(new_bin)
        new_bin.extend(chunk)
        bv["byteOffset"] = new_off
        bv["byteLength"] = len(chunk)

    while len(new_bin) % 4 != 0:
        new_bin.append(0)

    gltf["buffers"][0]["byteLength"] = len(new_bin)
    new_json = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(new_json) % 4 != 0:
        new_json += b" "

    new_total = 12 + 8 + len(new_json) + 8 + len(new_bin)
    out = bytearray()
    out.extend(struct.pack("<III", 0x46546C67, 2, new_total))
    out.extend(struct.pack("<II", len(new_json), 0x4E4F534A))
    out.extend(new_json)
    out.extend(struct.pack("<II", len(new_bin), 0x004E4942))
    out.extend(new_bin)

    with open(src_path, "wb") as f:
        f.write(out)


def main():
    os.makedirs(BACKUP_CLASSROOM, exist_ok=True)
    os.makedirs(BACKUP_HANDS, exist_ok=True)

    for folder, backup, max_d, q in [
        (CLASSROOM_DIR, BACKUP_CLASSROOM, 1024, 86),
        (HANDS_DIR, BACKUP_HANDS, 1024, 88),
    ]:
        for fname in sorted(os.listdir(folder)):
            if not fname.endswith(".glb"):
                continue
            fpath = os.path.join(folder, fname)
            bpath = os.path.join(backup, fname)
            if not os.path.exists(bpath):
                shutil.copy2(fpath, bpath)
            before = os.path.getsize(fpath)
            optimize_glb(fpath, max_dim=max_d, jpeg_quality=q)
            after = os.path.getsize(fpath)
            print(f"{fname}: {before} -> {after} bytes ({100.0 * after / before:.1f}%)")


if __name__ == "__main__":
    main()
