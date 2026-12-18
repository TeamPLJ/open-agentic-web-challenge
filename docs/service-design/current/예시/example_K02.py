"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('module')!='FACE' or not x.get('ready') or not isinstance(x.get('modelVersion'),str) or not x['modelVersion'].strip() or x['modelVersion']!=x.get('installed'):return {'state':'HOLD','released':True}
    if not x['consented'] or not x['allowed'] or not x['ready'] or x['purpose'] not in ('FACE_PAST','PROTECT') or x['source']!='SELF' or type(x.get('faces')) is not int or x['faces']!=1:return {'state':'HOLD','released':True}
    return dict(purpose=x['purpose'],ref=x['alias'],released=True)
