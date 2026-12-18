"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if 'types' in x and x.get('type') not in x['types']:return {'state':'REPLAN'}
    if not x['active'] or x['site'] not in x['sites'] or x['site'] not in x['available']:return {'state':'REPLAN'}
    if x['remaining']<1:return {'state':'OVER_BUDGET'}
    act={'URL':('PUBLIC','get_post_public'),'ACCOUNT':('ACCOUNT','lookup_profile'),'PAST':('FACE_PAST','match_past'),'COPY':('HASH','submit_hash')}.get(x['clue'])
    if not act or act[0] not in x['purposes']:return {'state':'REPLAN'}
    if x['clue']=='PAST' and not x['ready']:return {'state':'REPLAN'}
    if x['clue']=='COPY' and (x['site']!='SOCIAL' or x.get('type')=='IMPERSONATION'):return {'state':'REPLAN'}
    return dict(site=x['site'],action=act[1],remaining=x['remaining'])
