"""Read local raster headers only. Never fetch remote assets or inspect previews."""
import json
import sys
from pathlib import Path

import tifffile
from PIL import Image

root = (Path(__file__).resolve().parent.parent / "datasets").resolve()


def dimensions(name):
    try:
        path = Path(name).resolve(strict=True)
        if not path.is_relative_to(root) or not path.is_file():
            return None
        if path.suffix.lower() in (".tif", ".tiff"):
            with tifffile.TiffFile(path) as tif:
                page = tif.pages[0]
                return page.imagewidth, page.imagelength
        with Image.open(path, formats=["PNG", "JPEG", "WEBP"]) as img:
            return img.size
    except Exception:
        return None


if __name__ == "__main__":
    print(json.dumps([dimensions(name) for name in json.loads(sys.stdin.buffer.read())]))
