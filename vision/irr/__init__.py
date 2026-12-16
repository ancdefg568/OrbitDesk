import torch,hashlib
from pathlib import Path
from .network import IRR_DiffSR

def load(device):
    path=Path(__file__).resolve().parents[1]/"weights"/"irr-diffsr-x4.pth"
    with path.open("rb") as stream:
        digest=hashlib.file_digest(stream,"sha256").hexdigest()
    if digest!="661da375870ed30d722b1d95ee53b9a1eec019044004f086d44ff2b3e37c28ed":
        raise ValueError("IRR-DiffSR checkpoint mismatch")
    state=torch.load(path,map_location="cpu",weights_only=True)["params_ema"]
    model=IRR_DiffSR(n_encoder_res=9,dim=64,num_blocks=[13,1,1,1],num_refinement_blocks=13,
        heads=[1,2,4,8],ffn_expansion_factor=2.2,LayerNorm_type="BiasFree",scale=4,
        n_denoise_res=1,linear_start=.1,linear_end=.99,timesteps=4,local_prior_channels=0)
    model.load_state_dict(state,strict=True)
    return model.to(device).eval()
