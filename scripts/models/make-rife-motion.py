"""Builds assets/models/rife-motion.onnx from the RIFE 4.25 lite ONNX export (MIT).

pip install onnx numpy
curl -L -o rife_v425lite.onnx https://huggingface.co/t9749/rife-4.25-lite-onnx/resolve/8d1488a82e19fd2f2ca5b3ee1d1bfacd6787b9df/rife_v425lite.onnx
python make-rife-motion.py rife_v425lite.onnx assets/models/rife-motion.onnx

The original returns the finished in-between frame. This version stops earlier and returns what that frame is made from:
`motion` [1,5,H,W] = where to look in frame 0 (dx,dy), where to look in frame 1 (dx,dy), and how much of frame 0 to use (0..1).
The page runs it on a small copy and applies the result to the full-size frames. Weights are stored as float16 (half the
download) and turned back into float32 when the model loads.
"""
import hashlib, sys
import numpy as np, onnx
from onnx import helper, numpy_helper, TensorProto, utils

SHA = '702802d0862ab78f2d72133c6bc3768e7e89b81756f7cd51d1055a2fe3d06577'
FLOW, MASK = '/n/Add_35_output_0', '/n/Sigmoid_output_0'
src, dst = sys.argv[1:3]
assert hashlib.sha256(open(src, 'rb').read()).hexdigest() == SHA, 'unexpected source file'
m = onnx.load(src)
g = m.graph
g.node.append(helper.make_node('Concat', [FLOW, MASK], ['motion'], axis=1, name='motion_out'))
del g.output[:]
g.output.append(helper.make_tensor_value_info('motion', TensorProto.FLOAT, [1, 5, 'h', 'w']))
need, keep = {'motion'}, []                       # drop the nodes only the finished frame needed
for n in reversed(g.node):
    if any(o in need for o in n.output): keep.append(n); need.update(n.input)
keep.reverse()
casts, inits = [], []
for t in g.initializer:
    if t.name not in need: continue
    a = numpy_helper.to_array(t)
    if a.dtype == np.float32 and a.size > 64:
        inits.append(numpy_helper.from_array(a.astype(np.float16), t.name + '_f16'))
        casts.append(helper.make_node('Cast', [t.name + '_f16'], [t.name], to=TensorProto.FLOAT))
    else: inits.append(t)
del g.initializer[:]; g.initializer.extend(inits)
del g.node[:]; g.node.extend(casts + keep)
del g.value_info[:]
onnx.checker.check_model(m)
onnx.save(m, dst)
b = open(dst, 'rb').read()
print(len(b), hashlib.sha256(b).hexdigest())
