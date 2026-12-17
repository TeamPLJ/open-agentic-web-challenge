# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy==2.5.5", "onnx==1.23.2", "protobuf==7.37.0"]
# ///
"""발표 5쪽. 원본을 확인하고 로컬에서 가중치만 INT8로 보관한다."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import numpy as np
import onnx
from onnx import TensorProto as T, helper as hp, numpy_helper as nh

root = Path(__file__).resolve().parent.parent
catalog = json.loads((root / "models.json").read_text(encoding="utf-8"))
folder = root / ".local" / "models"


def verify(file, row):
    if file.is_symlink() or file.stat().st_size != row["size"]:
        raise ValueError(f"{file.name} 파일 형식 또는 크기 오류")
    with file.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != row["sha256"]:
            raise ValueError(f"{file.name} SHA-256 불일치")


def download(row, target):
    url = f"https://huggingface.co/{row['repo']}/resolve/{row['revision']}/{row['file']}"
    print("다운로드", row["file"], flush=True)
    with urlopen(url, timeout=120) as src, target.open("xb") as dest:
        if not src.url.startswith("https://"):
            raise ValueError("HTTPS 연결 필요")
        while data := src.read(1024**2):
            if dest.tell() + len(data) > row["size"]:
                raise ValueError("크기 초과")
            dest.write(data)
    verify(target, row)


def weight_axis(g):
    mapping={}
    for n in g.node:
        if n.op_type not in {'Gemm','MatMul','Conv'}:continue
        name=n.input[1]
        axis=0 if n.op_type=='Conv' or (n.op_type=='Gemm' and any(a.name=='transB' and a.i==1 for a in n.attribute)) else -1
        if name in mapping and mapping[name]!=axis:raise ValueError('inconsistent axis')
        mapping[name]=axis
    return mapping
def pack(m,mode):
    g=m.graph
    if mode not in ('h','q'):raise ValueError(mode)
    if any(x.version<7 for x in m.opset_import if not x.domain):raise ValueError('opset')
    axes=weight_axis(g)
    names=set(a.name for a in g.input)
    if any(t.name in names for t in g.initializer):raise ValueError('mutable weights')
    steps=[]
    scales=[]
    stats={}
    changed=0
    for i,t in enumerate(g.initializer):
        if t.name not in axes or t.data_type!=T.FLOAT or len(t.dims) not in [2,4] or np.prod(t.dims)<256:continue
        orig=t.name;axis=axes[orig]%len(t.dims)
        w=nh.to_array(t)
        if not np.all(np.isfinite(w)):raise ValueError('nonfinite')
        changed+=w.size
        name='plj'+mode+str(i)
        unique=name+'_encoded'
        if mode=='q':
            out=name+'_float'
            sn=name+'_scale'
            a=tuple(j for j in range(w.ndim) if j!=axis)
            scale=np.max(np.abs(w),axis=a,keepdims=True)/np.float32(127.)
            scale[scale==0]=1
            quant=np.clip(np.rint(w/scale),-127,127).astype(np.int8)
            scales.append(nh.from_array(scale,sn))
            steps.append(hp.make_node('Cast',[unique],[out],to=T.FLOAT))
            steps.append(hp.make_node('Mul',[out,sn],[orig]))
        else:
            quant=w.astype(np.float16)
            if not np.isfinite(quant).all():raise ValueError('overflow')
            steps.append(hp.make_node('Cast',[unique],[orig],to=T.FLOAT))
        t.CopyFrom(nh.from_array(quant,unique))
        bucket=str(w.ndim)+'d-axis'+str(axis)
        stats[bucket]=stats.get(bucket,0)+1
        del w,quant
    if not changed:raise ValueError('empty')
    g.initializer.extend(scales)
    before=list(g.node)
    del g.node[:]
    g.node.extend(steps+before)
    return int(changed),stats


def main():
    folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=folder) as tmp:
        for key in ("detector", "encoder"):
            row = catalog[key]
            dest = folder / row["file"]
            if dest.exists():
                verify(dest, row)
                continue
            ready = Path(tmp) / row["file"]
            if key == "detector":
                download(row, ready)
            else:
                source = Path(tmp) / "source.onnx"
                download(catalog["source"], source)
                print("KP-RPE + DFA 가중치 변환 중", flush=True)
                model = onnx.load_model(source, load_external_data=False)
                pack(model, "q")
                ready.write_bytes(model.SerializeToString())
                verify(ready, row)
            ready.rename(dest)
            print("검증 완료", dest.name, flush=True)


if __name__ == "__main__":
    main()
