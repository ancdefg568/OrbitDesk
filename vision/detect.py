import os, sys, json, hashlib, base64
from pathlib import Path
from collections import Counter

root = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
os.environ.update(YOLO_CONFIG_DIR=str(root / "config"), YOLO_OFFLINE="true",
                  YOLO_AUTOINSTALL="false", MPLBACKEND="Agg")
def offline(event,args):
    if event in ("socket.connect","socket.getaddrinfo","socket.sendto"):
        raise PermissionError("Offline inference")
sys.addaudithook(offline)
import cv2, tifffile, torch
import numpy as np
from ultralytics import YOLO

hashes = {
    "yolo26s-obb":"38dbd72ef6804f9bbbea7ad20f486e6ca6e093c8cd9bc857207a846565bd6e0b",
}

def detect(key,path,conf,device):
    file = root / "weights" / (key+".pt")
    if hashlib.sha256(file.read_bytes()).hexdigest()!=hashes[key]:
        raise ValueError("Checkpoint mismatch")
    torch.set_num_threads(6)
    net = YOLO(str(file))
    enhanced = path.parent == root.parent/"results"/"irr-diffsr-x4"
    if enhanced:
        import rasterio
        with rasterio.open(path) as src:
            img = np.ascontiguousarray(src.read([3,2,1]).transpose(1,2,0))
    elif path.parent.name=="ShanghaiHR" and path.suffix.lower()==".tif":
        import rasterio
        with rasterio.open(path) as ds:
            img = np.ascontiguousarray(ds.read([3,2,1]).transpose(1,2,0))
            img[ds.dataset_mask()==0] = 0
    elif path.suffix.lower() in (".tif",".tiff"):
        raw = tifffile.imread(path)
        if raw.shape!=(1024,1024,4) or raw.dtype!=np.uint16:
            raise ValueError("Expected Shanghai2025 RGBNIR uint16")
        img = np.clip(raw[:,:,2::-1].astype(np.float32)*(255/2500),0,255).astype(np.uint8)
    else:
        img = cv2.imdecode(np.fromfile(path,dtype=np.uint8),cv2.IMREAD_COLOR)
    positions = [(0,0)]
    if enhanced:
        # Work in SR pixels until global suppression, then return source coordinates.
        size = 1024
        def starts(length):
            last = max(0,length-size)
            return list(range(0,last,size*7//8)) + [last]
        positions = [(x,y) for y in starts(img.shape[0]) for x in starts(img.shape[1])]
    ds = []
    for x,y in positions:
        tile = img
        if enhanced:
            tile = img[y:y+size,x:x+size].copy()
        r = net.predict(tile,imgsz=1024,conf=conf,device=device,verbose=False,save=False)[0]
        for b in r.obb.cpu():
            pts = b.xyxyxyxy[0].numpy()+[x,y]
            ds.append(dict(label=r.names[int(b.cls.item())],
                           confidence=round(b.conf.item(),5),polygon=pts.round(1).tolist()))
    if enhanced:
        keep = []
        for label in sorted({d["label"] for d in ds}):
            ids = [i for i,d in enumerate(ds) if d["label"]==label]
            rects = [cv2.minAreaRect(np.asarray(ds[i]["polygon"],np.float32)) for i in ids]
            scores = [ds[i]["confidence"] for i in ids]
            chosen = cv2.dnn.NMSBoxesRotated(rects,scores,0.,0.4)
            keep.extend(ids[int(i)] for i in np.asarray(chosen).flatten())
        ds = [ds[i] for i in keep]
        ds.sort(key=lambda d:-d["confidence"])
        img = cv2.resize(img,None,fx=.25,fy=.25,interpolation=cv2.INTER_AREA)
        for d in ds:
            d["polygon"] = (np.asarray(d["polygon"])/4).round(2).tolist()
    for d in ds:
        cv2.polylines(img,[np.array(d["polygon"],dtype=np.int32)],True,(0,230,255),2)
    return dict(device=("GPU · CUDA · "+torch.cuda.get_device_name(device) if device!="cpu" else "cpu"),width=img.shape[1],height=img.shape[0],count=len(ds),
                classes=dict(Counter(d["label"] for d in ds)),detections=ds,
                preview="data:image/jpeg;base64,"+base64.b64encode(cv2.imencode(".jpg",img)[1]).decode())

if __name__=="__main__":
    args = (sys.argv[1],Path(sys.argv[2]),float(sys.argv[3]))
    preferred = os.getenv("ORBIT_VISION_DEVICE","auto").lower()
    if preferred != "cpu" and torch.cuda.is_available():
        try:
            result = detect(*args,0)
        except RuntimeError as error:
            if preferred == "cuda" or not any(word in str(error).lower() for word in ("cuda","cudnn","cublas","nvidia")):
                raise
            print("CUDA unavailable:",ascii(error),file=sys.stderr)
            result = None
        if result is None:
            torch.cuda.empty_cache()
            result = detect(*args,"cpu")
            result["fallback"] = "CUDA"
    elif preferred == "cuda":
        raise RuntimeError("CUDA required but unavailable")
    else:
        result = detect(*args,"cpu")
    print(json.dumps(result))

