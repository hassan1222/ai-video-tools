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
  // ISNet "general use" from DIS (Apache-2.0): finds what a photo is about, for the photo background remover
  subject: { label: 'subject finder', workers: 1, files: [{ url: hf('Ko033/isnet-general-use-onnx', '5349b617911fd60c619b52f32e2b593517b78df3', 'onnx/model_quantized.onnx'), sha256: '5039225b9a4ac3df55f185d24b7a92d640c86cc4747002d7f23351e394de03a6', size: 45902969 }] },
  // MediaPipe Selfie Segmentation (Apache-2.0): a quick, rough body finder, for when no face is visible
  selfie: { label: 'person finder', workers: 1, files: [{ url: hf('onnx-community/mediapipe_selfie_segmentation', 'be49485c8e027524be38591817fc5cd31bd9d00e', 'onnx/model.onnx'), sha256: '3241ac4ad8aa35bdaf33946776db29f7c283a413aa0b0dacb9483594b4531aad', size: 462352 }] },
  // D-FINE nano trained on license plates by tinylens (Apache-2.0): for photos. Found 153 of 162 plates in two labelled sets (YOLOX-S: 124) with fewer false ones
  platephoto: { label: 'plate finder', workers: 1, files: [{ url: hf('tinylens/license-plate-detector-small', '1b6f82f3be16c1fa1214576807721202275357e7', 'onnx/model_quantized.onnx'), sha256: 'ff35cd3fc3373a4e93f02e7b352830befceaa20629c1718dca0bf3fb3039b9a2', size: 7104569 }] },
  // YOLOX-S license plate detector (Apache-2.0): for video
  plates: { label: 'plate finder', workers: 1, files: [{ url: hf('autolane/yolox-s-alpr', '72332940134a1afd244576e09f84dc8fe94414a2', 'yolox_plates_s.onnx'), sha256: 'f9302f8c9a951861cf5e1266951d3962ce299b6636e73fa32032ffe38fe90ee7', size: 35753707 }] },
  // PP-OCRv5 by PaddleOCR (Apache-2.0): finds text in photos and reads it
  textfind: { label: 'text finder', workers: 1, files: [{ url: hf('webnn/PP-OCRv5-ONNX', '006b4419a415072fbb16a1d7d0d8548f789a8fae', 'ch_PP-OCRv5_det.onnx'), sha256: 'd7fe3ea74652890722c0f4d02458b7261d9f5ae6c92904d05707c9eb155c7924', size: 4748769 }] },
  latin: { label: 'text reader', workers: 1, files: [{ url: hf('monkt/paddleocr-onnx', '7b02d0a30a07ba2b92ad1ff5a8941ae2c633de65', 'languages/latin/rec.onnx'), sha256: '614ffc2d6d3902d360fad7f1b0dd455ee45e877069d14c4e51a99dc4ef144409', size: 7862832 }] },
  eslav: { label: 'text reader', workers: 1, files: [{ url: hf('monkt/paddleocr-onnx', '7b02d0a30a07ba2b92ad1ff5a8941ae2c633de65', 'languages/eslav/rec.onnx'), sha256: 'dc6bf0e855247decce214ba6dae5bc135fa0ad725a5918a7fcfb59fad6c9cdee', size: 7870092 }] },
  // Scratch finder of Microsoft's "Bringing Old Photos Back to Life" (MIT): tells scratches, folds and dust from the picture itself
  scratches: { label: 'scratch finder', workers: 1, files: [{ url: hf('Saimon8420/old-photo-scratch-detection-web', 'fdaf4799eaeb7f0ad50ea9e88ac86505486ce3be', 'scratch_detection_fp16w.onnx'), sha256: '842a7bb191664c3746a635f5a0b9734098d2558712d047e902ef8d39abb96541', size: 75378775 }] },
};
