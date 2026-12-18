"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if not isinstance(x.get('caseId'),str) or not x['caseId'].strip() or ('STATUS' not in x['purposes'] and x.get('requestIds')):return {'active':False}
    if not isinstance(x.get('grant'),str) or not x['grant'].strip() or not x['agree'] or not x['sites'] or not x['purposes'] or set(x['sites'])-{'SOCIAL','VIDEO'} or set(x['purposes'])-{'REPORT','STATUS','FACE_PAST','PUBLIC','ACCOUNT','HASH','PROTECT','NOTICE','CANCEL'}:return {'active':False}
    if 'STATUS' in x['purposes'] and (len(x['sites'])!=1 or x['purposes']!=['STATUS'] or len(x.get('requestIds',[]))!=1 or not isinstance(x['requestIds'][0],str) or not x['requestIds'][0].strip()):return {'active':False}
    return dict(caseId=x['caseId'],sites=x['sites'],grant=x['grant'],active=True,purposes=x['purposes'],requestIds=x.get('requestIds',[]))
