"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    module=x.get('module')
    required=['source','data','criteria','compatible']+(['weights','separate'] if module=='FACE' else ['copyValidation'])
    ready=module in ('HASH','FACE') and isinstance(x.get('modelVersion'),str) and bool(x['modelVersion'].strip()) and all(x.get(k) is True for k in required)
    return dict(module=module,modelVersion=x.get('modelVersion'),ready=ready)
