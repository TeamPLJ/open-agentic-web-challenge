"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if not x['confirmed'] or x['subject']!='SELF_ADULT' or x['region'] not in ('US','KR'):return {'state':'GUIDANCE'}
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
