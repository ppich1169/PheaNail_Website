# nail32.tflite -> nail16.tflite, with half-float weights
from litert_quantizer import quantizer
q=quantizer.Quantizer('nail32.tflite')
from litert_quantizer.recipe import qtyping,AlgorithmName
q.update_quantization_recipe(regex='.*',operation_name=qtyping.TFLOperationName.ALL_SUPPORTED,algorithm_key=AlgorithmName.FLOAT_CASTING,op_config=qtyping.OpQuantizationConfig(weight_tensor_config=qtyping.TensorQuantizationConfig(num_bits=16,dtype=qtyping.TensorDataType.FLOAT),compute_precision=qtyping.ComputePrecision.FLOAT))
q.quantize().export_model('nail16.tflite',overwrite=True)
