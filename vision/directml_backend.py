import ctypes as ct
from uuid import UUID

def adapters():
    # IDXGIFactory::EnumAdapters uses the same device indices as DirectML.
    ptr = ct.c_void_p
    def method(obj, index, *args):
        table = ct.cast(obj, ct.POINTER(ct.POINTER(ptr))).contents
        return ct.WINFUNCTYPE(ct.c_long, ptr, *args)(table[index])
    factory = ptr()
    iid = UUID('7b7166ec-21c7-44ae-b21a-c9ae321ae369').bytes_le
    if ct.windll.dxgi.CreateDXGIFactory(iid,ct.byref(factory)):
        raise RuntimeError("DXGI unavailable")
    devices = []
    try:
        for index in range(16):
            obj = ptr()
            if method(factory,7,ct.c_uint,ptr)(factory,index,ct.byref(obj)):
                break
            try:
                desc = ct.create_string_buffer(512)
                if method(obj,8,ptr)(obj,desc)==0:
                    name = ct.wstring_at(desc,128).split(chr(0))[0]
                    if "Microsoft" not in name:
                        devices.append((index,name))
            finally:
                method(obj,2)(obj)
    finally:
        method(factory,2)(factory)
    return sorted(devices,key=lambda d:"NVIDIA" not in d[1])

import ast
import hashlib
import numpy as np
checks = {
    "yolo11s_tci": "c0864751fb069a081c4ae475da137814d1c88fcf0b710904ec3d90a3b1bde5a1",
    "yolo26s-obb": "4aeb6bdae3381d1c4ffb8780d5b5608116abbb46e31c33d42209beba3f3fe587"
}

class DirectModel:
    def __init__(self, file):
        # Initialize DXGI before loading the DirectML runtime.
        index,self.name = adapters()[0]
        import onnxruntime as ort
        if hashlib.sha256(file.read_bytes()).hexdigest()!=checks[file.stem]:
            raise ValueError("ONNX checksum mismatch")
        options = ort.SessionOptions()
        options.enable_mem_pattern = False
        options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        self.session = ort.InferenceSession(str(file),options,providers=[
            ("DmlExecutionProvider",{"device_id":index})])
        if self.session.get_providers()[0] != "DmlExecutionProvider":
            raise RuntimeError("DirectML unavailable")
        self.session.disable_fallback()
        self.names = ast.literal_eval(self.session.get_modelmeta().custom_metadata_map["names"])
        self.obb = file.stem=="yolo26s-obb"

    def predict(self, image, conf):
        import torch
        from ultralytics.utils import nms, ops
        from ultralytics.engine.results import Results
        
        from ultralytics.data.augment import LetterBox
        inp = self.session.get_inputs()[0]
        size = tuple(inp.shape[2:])
        padded = LetterBox(size,auto=False)(image=image)
        rgb = np.ascontiguousarray(padded[:,:,::-1].transpose(2,0,1)[None],dtype=np.float32)/255
        raw = self.session.run(None,{inp.name:rgb})[0]
        det = nms.non_max_suppression(torch.from_numpy(raw),conf,0.7,nc=len(self.names),rotated=self.obb)[0]
        det[:,:4] = ops.scale_boxes(size,det[:,:4],image.shape,xywh=self.obb)
        boxes = {"obb":det[:,[0,1,2,3,6,4,5]]} if self.obb else {"boxes":det}
        return Results(image,path="",names=self.names,**boxes)


