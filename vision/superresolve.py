"""IRR-DiffSR x4 RGB display product. Coordinates always refer to the original footprint."""
from pathlib import Path
import base64, hashlib, json, os, sys, uuid
import numpy as np
import rasterio
from rasterio.windows import Window
from rasterio.transform import Affine
import torch
import cv2

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import irr

TILE, HALO, SCALE = 256, 16, 4


def rgb(raw, landsat):
    a = raw.astype(np.float32)
    # RGB only; use one transfer function across tile boundaries.
    a = (a * 0.0000275 - 0.2) / 0.25 if landsat else a / 2500
    return np.clip(a, 0, 1)


@torch.inference_mode()
def render(src, dst, model, device, landsat):
    for y in range(0,src.height,TILE):
        for x in range(0,src.width,TILE):
            w,h = min(TILE,src.width-x),min(TILE,src.height-y)
            left,top = max(0,x-HALO), max(0,y-HALO)
            right,bottom = min(src.width,x+w+HALO),min(src.height,y+h+HALO)
            window = Window(left,top,right-left,bottom-top)
            raw = src.read([1,2,3],window=window)
            valid = (src.dataset_mask(window=window)>0) & raw.any(axis=0)
            a = rgb(raw,landsat)
            a[:,~valid]=0
            a = np.pad(a,((0,0),(0,-a.shape[1]%8),(0,-a.shape[2]%8)),mode="reflect")
            # Reuse the same initial latent on adjacent tiles to limit boundary changes.
            torch.manual_seed(0)
            out = model(torch.from_numpy(a).unsqueeze(0).to(device))[0]
            i,j = x-left,y-top
            core = out[:,4*j:4*(j+h),4*i:4*(i+w)]
            if not torch.isfinite(core).all():
                raise ValueError("Non-finite SR output")
            values = core.clamp(0,1).mul(255).round().byte().cpu().numpy()
            mask = valid[j:j+h,i:i+w].repeat(4,0).repeat(4,1)
            values[:,~mask]=0
            target = Window(4*x,4*y,4*w,4*h)
            dst.write(values,window=target)
            dst.write_mask(mask,window=target)
            del out, core


def process(source, key, bands, device):
    with source.open("rb") as stream:
        digest=hashlib.file_digest(stream,"sha256").hexdigest()
    if digest!=key:
        raise ValueError("Source checksum mismatch")
    folder=ROOT.parent/"results"/"irr-diffsr-x4"
    folder.mkdir(parents=True,exist_ok=True)
    target=folder/(digest+".tif")
    cached=target.exists()
    if not cached:
        tmp=target.with_suffix("."+uuid.uuid4().hex+".tmp")
        try:
            with rasterio.Env(GDAL_TIFF_INTERNAL_MASK=True), rasterio.open(source) as src:
                if src.count<3 or src.dtypes[0]!="uint16" or not src.crs:
                    raise ValueError("Expected georeferenced RGB-NIR uint16")
                with rasterio.open(tmp,"w",driver="GTiff",width=4*src.width,height=4*src.height,
                        count=3,dtype="uint8",compress="deflate",tiled=True,photometric="RGB",
                        crs=src.crs,transform=src.transform*Affine.scale(.25)) as dst:
                    dst.update_tags(model="IRR-DiffSR x4 EMA",source_sha256=digest,
                        product="Synthetic RGB display only",bands=bands,device=device)
                    render(src,dst,irr.load(device),device,bands.startswith("B4,"))
            os.replace(tmp,target)
        finally:
            tmp.unlink(missing_ok=True)
    with rasterio.open(target) as dst:
        ratio=min(1,1280/max(dst.width,dst.height))
        a=dst.read(out_shape=(3,round(dst.height*ratio),round(dst.width*ratio)),
                   resampling=rasterio.enums.Resampling.average)
        preview=cv2.imencode(".jpg",a[::-1].transpose(1,2,0))[1]
        return dict(width=dst.width,height=dst.height,scale=4,cached=cached,
            device=dst.tags()["device"],file=target.name,
            preview="data:image/jpeg;base64,"+base64.b64encode(preview).decode())


if __name__=="__main__":
    torch.set_num_threads(6)
    mode=os.getenv("ORBIT_VISION_DEVICE","auto").lower()
    device="cuda:0" if mode!="cpu" and torch.cuda.is_available() else "cpu"
    if mode=="cuda" and device=="cpu":
        raise RuntimeError("CUDA unavailable")
    args=Path(sys.argv[1]),sys.argv[2],sys.argv[3]
    try:
        result=process(*args,device)
    except torch.cuda.OutOfMemoryError:
        if mode=="cuda": raise
        result=None
    if result is None:
        torch.cuda.empty_cache()
        result=process(*args,"cpu")
    print(json.dumps(result))
