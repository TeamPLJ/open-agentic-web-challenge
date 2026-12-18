"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    b=x['args']; invalid={'code':'INVALID','stored':0}
    if not x['verified'] or set(b)!={'kind','ref','requestId'} or not all(isinstance(i,str) and i.strip() for i in b.values()):return invalid
    if not x.get('account') or x['account']!=x.get('owner') or x.get('recordSite')!=x['site'] or x['site'] not in ('SOCIAL','VIDEO') or b['ref']!=x.get('recordRef'):return {'code':'NOT_FOUND','stored':0}
    if b['kind']=='CANCEL':
        if b['ref']!=x['registration']:return invalid
    elif b['kind']=='HASH':
        if x['site']!='SOCIAL' or x.get('type') not in ('NCII','SYNTHETIC'):return invalid
    elif b['kind']=='PROTECT':
        if x.get('type')!='SYNTHETIC' and not (x['site']=='SOCIAL' and x.get('type')=='IMPERSONATION'):return invalid
    else:return invalid
    if x['previous']:
        prev=x['previous']
        if prev.get('owner')!=x['account'] or prev.get('site')!=x['site']:return dict(code='NOT_FOUND',stored=0)
        if b!=prev['args'] or prev['reply']['site']!=x['site'] or prev['reply']['requestId']!=b['requestId']:return dict(code='CONFLICT',stored=0)
        return dict(reply=prev['reply'],stored=0)
    if b['kind']=='HASH':return dict(reply=dict(site=x['site'],requestId=b['requestId'],receiptId=x['receipt'],code='RESOLVED',revision=1),stored=1)
    if type(x.get('registered')) is not bool:return invalid
    if b['kind']=='CANCEL' and not x['registered']:return invalid
    if b['kind']=='PROTECT' and x['registered']:return dict(code='IN_PROGRESS',stored=0)
    registry={}
    if x.get('trackRegistration'):
        registry['currentRegistration']=dict(site=x['site'],registration=x['registration'],owner=x['account'],enabled=b['kind']=='PROTECT')
    return dict(**registry,reply=dict(site=x['site'],requestId=b['requestId'],receiptId=x['receipt'],registration=x['registration'],enabled=b['kind']!='CANCEL',code='RESOLVED',revision=1),stored=1)
