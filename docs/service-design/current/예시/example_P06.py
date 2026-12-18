"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if not x.get('qualified') is True or x['subject']!='SELF_ADULT' or x['region'] not in ('US','KR'):return {'state':'GUIDANCE'}
    typ=x['type']; service=x['service']
    if x['site']!={'PROFILE':'SOCIAL','PHOTO':'SOCIAL','VIDEO':'VIDEO'}.get(service):return {'state':'GUIDANCE'}
    if typ=='IMPERSONATION':
        form={'PROFILE':('F2',['displayName','profile','capacity']),'PHOTO':('I2',['profile','userName','capacity'])}.get(service)
        if form:return dict(formId=form[0],common=[],local=form[1])
    elif typ in ('NCII','SYNTHETIC'):
        if service=='PROFILE' and x['region']=='US' and x.get('intimate') is True:return dict(formId='F1',common=['capacity','kind','consent'],local=['ageAtCreation'])
        if service=='PHOTO':return dict(formId='I1',common=[],local=['subject','relationship','position'])
        if service=='VIDEO':return dict(formId='Y1',common=['capacity','description'],local=['position','medium']+(['change'] if typ=='SYNTHETIC' else [])+['timeRange'])
    return {'state':'GUIDANCE'}
