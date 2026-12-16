"""Render a full pixel grid for the local viewer; never use the thumbnail."""
import hashlib,sys
from pathlib import Path
import numpy as np
import rasterio
from PIL import Image

path,bands,digest=sys.argv[1:]
if digest:
    with Path(path).open("rb") as f:
        if hashlib.file_digest(f,"sha256").hexdigest()!=digest:
            raise ValueError("File changed")
with rasterio.open(path,driver={".png":"PNG",".jpg":"JPEG",".jpeg":"JPEG"}.get(Path(path).suffix.lower(),"GTiff")) as src:
    if src.width*src.height>64000000:
        raise ValueError("Image too large")
    valid=src.dataset_mask()>0
    if src.count==2 and bands=="VV,VH":
        a=10*np.log10(np.maximum(src.read().astype("float32"),1e-8))
        rgb=np.stack((a[0],a[1],a[0]-a[1]))
        for channel in rgb:
            lo,hi=np.percentile(channel[valid],[2,98])
            channel[:]=(channel-lo)*255/max(hi-lo,1e-6)
    else:
        rgb=src.read([1,2,3] if src.count>=3 else [1,1,1])
        if rgb.dtype!=np.uint8:
            rgb=rgb.astype("float32")
            rgb=(rgb*.0000275-.2)*1020 if bands.startswith("B4,") else rgb*(255/2500)
    rgb[:,~valid]=0
    im=Image.fromarray(np.clip(rgb,0,255).astype("uint8").transpose(1,2,0))
    im.save(sys.stdout.buffer,format="JPEG",quality=95,subsampling=0)
