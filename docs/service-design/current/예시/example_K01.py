"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('module')!='HASH' or not x.get('ready') or not isinstance(x.get('modelVersion'),str) or not x['modelVersion'].strip() or x['modelVersion']!=x.get('installed'):return {'state':'HOLD','released':True}
    if not x['allowed'] or not x['consented'] or x['source']!='COPY' or x['purpose']!='HASH':return {'state':'HOLD','released':True}
    return dict(ref=x['alias'],purpose='HASH',released=True)
