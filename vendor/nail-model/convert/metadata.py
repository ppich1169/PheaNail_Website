import sys,flatbuffers
from mediapipe.tasks.metadata import metadata_schema_py_generated as S
from mediapipe.tasks.metadata import schema_py_generated as T
for a in sys.argv[1:]:
    m=S.ModelMetadataT();m.name='Nail segmenter';m.license='AGPL-3.0. YOLOv8 (Ultralytics) weights by mnemic, huggingface.co/mnemic/nails_seg_yolov8, trained on Personal Projects/Nails Segmentation (CC BY 4.0). Converted for the browser.'
    i=S.TensorMetadataT();i.name='image';i.content=S.ContentT();i.content.contentPropertiesType=S.ContentProperties.ImageProperties;i.content.contentProperties=S.ImagePropertiesT();i.content.contentProperties.colorSpace=S.ColorSpaceType.RGB
    u=S.ProcessUnitT();u.optionsType=S.ProcessUnitOptions.NormalizationOptions;u.options=S.NormalizationOptionsT();u.options.mean=[0.];u.options.std=[255.];i.processUnits=[u]
    i.stats=S.StatsT();i.stats.max=[1.];i.stats.min=[0.]
    o=S.TensorMetadataT();o.name='nail'
    g=S.SubGraphMetadataT();g.inputTensorMetadata=[i];g.outputTensorMetadata=[o];m.subgraphMetadata=[g]
    b=flatbuffers.Builder(0);b.Finish(m.Pack(b),b'M001')
    raw=open(a,'rb').read();t=T.ModelT.InitFromPackedBuf(raw,0)
    import numpy as np
    for q in t.buffers:
        if q.size and q.offset>1:q.data=np.frombuffer(raw,np.uint8,q.size,q.offset);q.offset=q.size=0
    B=T.BufferT();B.data=list(bytes(b.Output()));t.buffers.append(B)
    e=T.MetadataT();e.name=b'TFLITE_METADATA';e.buffer=len(t.buffers)-1;t.metadata=(t.metadata or [])+[e]
    c=flatbuffers.Builder(1<<26);c.Finish(t.Pack(c),b'TFL3');open(a.replace('.tflite','m.tflite'),'wb').write(c.Output())
