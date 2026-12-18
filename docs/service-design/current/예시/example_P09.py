"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    prev=x['record'];code=x['transition']
    allowed={'PENDING':['NEED_INFO','RESOLVED','DECLINED','NO_ACTION'],'NEED_INFO':['PENDING']}
    if not x['authorized'] or code not in allowed.get(prev['code'],[]):return {'code':'INVALID'}
    new=dict(prev,code=code,revision=prev['revision']+1)
    if code=='NEED_INFO':
        original=x.get('original',{})
        names={'Y1':['capacity','description','position','medium','timeRange']+(['change'] if original.get('category')=='SYNTHETIC' else []),
               'F1':['capacity','kind','consent','ageAtCreation'],'F2':['displayName','profile','capacity'],
               'I1':['subject','relationship','position'],'I2':['profile','userName','capacity']}
        form=original.get('formId')
        if original.get('requestId')!=prev['requestId'] or original.get('postId')!=x.get('postId') or {'Y1':'VIDEO','F1':'PROFILE','F2':'PROFILE','I1':'PHOTO','I2':'PHOTO'}.get(form)!=x.get('service'):return {'code':'INVALID'}
        if any(k not in names.get(form,[]) for k in x.get('missing',[])):return {'code':'INVALID'}
        if not x.get('missing') or x.get('service') not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(prev['site'],[]) or not x.get('postId'):return {'code':'INVALID'}
        if not all(isinstance(z,str) and z in ('capacity','description','timeRange','position','medium','change','displayName','profile','userName','relationship','subject','kind','consent','ageAtCreation') for z in x['missing']):return {'code':'INVALID'}
        new.update(service=x['service'],postId=x['postId'],missing=x['missing'])
    else:new.pop('missing',None)
    return new
