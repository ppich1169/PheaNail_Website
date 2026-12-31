# Nail model

`nail.pack` finds fingernails in a picture. `nail-model.js` runs it in the visitor's browser with the MediaPipe files in `vendor/mediapipe/`. No picture leaves the device.

- **Weights:** `nails_seg_s_yolov8_v1.pt` by mnemic, https://huggingface.co/mnemic/nails_seg_yolov8 (listed as CC BY 4.0)
- **Network and training code:** YOLOv8 by Ultralytics, https://github.com/ultralytics/ultralytics, AGPL-3.0. Ultralytics says models trained with it are AGPL-3.0 too, so this site's code is as well (see `LICENSE`).
- **Training photos:** "Nails Segmentation" by Personal Projects on Roboflow Universe, CC BY 4.0, https://universe.roboflow.com/personal-projects-jfbag/nails_segmentation

Changes from the original: the box and list output is replaced by one 80 x 80 map of how likely each spot is nail, the coarsest detection grid is dropped, the picture size is 320, and the weights are stored as 8-bit numbers. `convert/` has the scripts that made `nail.pack`:

1. `python convert.py` (needs `ultralytics`, `litert-torch` and `n.pt`, the original weights)
2. `python half.py` (needs `litert-quantizer`)
3. `python metadata.py nail16.tflite` (needs `mediapipe`)
4. `python pack.py` (needs `mediapipe`)
