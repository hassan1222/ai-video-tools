// The models the image tools use. Every file is pinned to an exact version and checked by SHA-256 before it is used.
const hf = (repo, rev, path) => `https://huggingface.co/${repo}/resolve/${rev}/${path}`;
export const MODELS = {
  // Real-ESRGAN "general x4v3" (BSD-3-Clause). Ships with the site (4.9 MB).
  esrgan: { label: 'enlarger', files: [{ url: new URL('../models/realesrgan-x4v3.onnx', import.meta.url).href, sha256: '83adcbbe5f96dc323c839abef6ca540e719bbdbd4c1bc91ffc7526f83073bedf', size: 4876654 }] },
  // RIFE 4.25 lite (MIT): finds how things move between two video frames. Ships with the site (11 MB).
  rife: { label: 'motion model', files: [{ url: new URL('../models/rife-motion.onnx', import.meta.url).href, sha256: '2ec0537ff013b56c9a5f403fa08a77ee2f00004e8b79dbef09eb39f6ac15c038', size: 11425398 }] },
  // SCUNet blind real-world denoiser, PSNR variant (Apache-2.0). Weights are in a second file.
  scunet: {
    label: 'noise remover', workerBytes: 77e6,
    files: [
      { url: hf('Heliosoph/scunet-onnx', '6d11417ee2fbcc73783c502a238ac115097754fe', 'scunet_color_real_psnr.onnx'), sha256: '231be201ab413dbc999d7951caa9844846b93a12a40a41e037d6b5888ed4e88c', size: 3798678 },
      { url: hf('Heliosoph/scunet-onnx', '6d11417ee2fbcc73783c502a238ac115097754fe', 'scunet_color_real_psnr.onnx.data'), sha256: '98825ea1210b641c71e5f052f582c70c49fd44b35387ebe2c034268c17df3feb', size: 73138176, external: 'scunet_color_real_psnr.onnx.data' },
    ],
  },
  // DDColor tiny (Apache-2.0)
  ddcolor: { label: 'colorizer', workers: 1, files: [{ url: hf('animateoldphotosai/ddcolor-tiny-onnx', 'cf914c7c2c213a270e3a7f723cb827cec941c296', 'model.onnx'), sha256: '5ca87ea29b3ee557ee8aaf33cddb75f9c2f924d7ad09a592136ac70a0265d5d7', size: 135602344 }] },
  // MODNet portrait matting (Apache-2.0)
  modnet: { label: 'person finder', workers: 1, files: [{ url: hf('Xenova/modnet', 'fa2fa546052fba4c08921230a26cc69a333fca12', 'onnx/model.onnx'), sha256: '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9', size: 25888640 }] },
  // PP-MattingV2 "human" by PaddleSeg (Apache-2.0): the person cut-out for video. It keeps whole people, several at once, where MODNet loses parts of them.
  matting: { label: 'person finder', workers: 1, files: [{ url: hf('t04glovern/ppmattingv2-human-onnx', '4bf7a0e78b8bd81d1c3e6560a1471d91251374c1', 'model.onnx'), sha256: 'dd92d01d9696352ad5036f7f9a4c8515cb7de552f2580e29b3556cf5b9f04cc5', size: 35947281 }] },
  // MediaPipe Selfie Segmentation (Apache-2.0): a quick, rough body finder, for when no face is visible
  selfie: { label: 'person finder', workers: 1, files: [{ url: hf('onnx-community/mediapipe_selfie_segmentation', 'be49485c8e027524be38591817fc5cd31bd9d00e', 'onnx/model.onnx'), sha256: '3241ac4ad8aa35bdaf33946776db29f7c283a413aa0b0dacb9483594b4531aad', size: 462352 }] },
  // YOLOX-S license plate detector (Apache-2.0)
  plates: { label: 'plate finder', workers: 1, files: [{ url: hf('autolane/yolox-s-alpr', '72332940134a1afd244576e09f84dc8fe94414a2', 'yolox_plates_s.onnx'), sha256: 'f9302f8c9a951861cf5e1266951d3962ce299b6636e73fa32032ffe38fe90ee7', size: 35753707 }] },
};
