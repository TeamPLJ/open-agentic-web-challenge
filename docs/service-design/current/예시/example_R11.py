"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    pair={'site':x['site'],'requestId':x['requestId']}
    g=x['newGrant']
    if not g.get('grant') or 'spent' not in x or g['grant'] in x['spent']:return {'state':'STOP','calls':0}
    if not isinstance(x.get('requestId'),str) or not x['requestId'].strip():return {'state':'STOP','calls':0}
    if not x['login'] or not x['fresh'] or pair not in x['requests'] or not g.get('active') or g['caseId']!=x['caseId'] or g['purposes']!=['STATUS'] or g['sites']!=[x['site']] or g['requestIds']!=[x['requestId']]:return {'state':'STOP','calls':0}
    if not x['retry'] and (x['history']!='UNKNOWN' or x['retries']!=0):return {'state':'STOP','calls':0}
    if x['retry'] and (x['history']!='LOOKUP_FAILED' or not x['sameTab'] or x['retries']!=0):return {'state':'STOP','calls':0}
    return dict(site=x['site'],action='report_status',args={'requestId':x['requestId']},statusReads=1,retries=int(x['retry']))
