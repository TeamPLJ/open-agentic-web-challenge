"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    prev=x['record'];code=x['transition']
    allowed={'PENDING':['NEED_INFO','RESOLVED','DECLINED','NO_ACTION'],'NEED_INFO':['PENDING']}
    if not x['authorized'] or code not in allowed.get(prev['code'],[]):return {'code':'INVALID'}
    new=dict(prev,code=code,revision=prev['revision']+1)
    if code=='NEED_INFO':
        if not x.get('missing') or x.get('service') not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(prev['site'],[]) or not x.get('postId'):return {'code':'INVALID'}
        if not all(isinstance(z,str) and z in ('capacity','description','timeRange','position','medium','change','displayName','profile','userName','relationship','subject','kind','consent','ageAtCreation') for z in x['missing']):return {'code':'INVALID'}
        new.update(service=x['service'],postId=x['postId'],missing=x['missing'])
    else:new.pop('missing',None)
    return new
