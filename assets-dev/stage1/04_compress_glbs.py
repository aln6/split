"""Re-encodes embedded GLB textures as JPEG (keeps the 2K desk top). Usage: python 04_compress_glbs.py file.glb ..."""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "classroom"))
from optimize_glbs import optimize_glb

for p in sys.argv[1:]:
    before = os.path.getsize(p)
    optimize_glb(p, max_dim=2048, jpeg_quality=87)
    print(os.path.basename(p), before // 1024, "->", os.path.getsize(p) // 1024, "KB")
