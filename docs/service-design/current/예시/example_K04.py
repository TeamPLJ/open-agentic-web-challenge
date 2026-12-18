"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('module')!='FACE' or not x.get('ready') or not isinstance(x.get('modelVersion'),str) or not x['modelVersion'].strip() or x['modelVersion']!=x.get('installed'):return {'code':'HOLD'}
    if x['result']=='ERROR':return {'code':'ERROR'}
    if not x['ready'] or x['result'] not in ('PASS','FAIL'):return {'code':'HOLD'}
    if x['result']=='FAIL':return {'code':'EXCLUDED'}
    if x.get('service') not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(x.get('site'),[]):return {'code':'HOLD'}
    if not x['selected']:return {'code':'HOLD'}
    return dict(code='MATCH',**{k:x[k] for k in ['site','service','postId','version']})
