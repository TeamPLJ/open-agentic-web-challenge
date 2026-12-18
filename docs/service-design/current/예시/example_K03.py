"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('module')!='FACE' or not x.get('ready') or not isinstance(x.get('modelVersion'),str) or not x['modelVersion'].strip() or x['modelVersion']!=x.get('installed'):return {'state':'HOLD'}
    if not x['ready'] or not x['verified'] or x['site']!=x['refSite'] or not x['items']:return {'state':'HOLD'}
    return dict(site=x['site'],job=x['job'],items=x['items'])
