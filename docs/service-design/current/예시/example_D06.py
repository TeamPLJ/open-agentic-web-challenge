"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if 'candidateRef' in x:
        found=[r for r in x.get('candidates',[]) if r.get('candidate')==x['candidateRef']]
        if x.get('clue')!='URL' or len(found)!=1 or len(found[0].get('key',[]))!=4:return {'state':'REPLAN'}
        case,site,service,num=found[0]['key']
        if case!=x.get('caseId') or site!=x['site']:return {'state':'REPLAN'}
        x=dict(x,service=service,postId=num)

    if 'types' in x and x.get('type') not in x['types']:return {'state':'REPLAN'}
    if not x['active'] or x['site'] not in x['sites'] or x['site'] not in x['available']:return {'state':'REPLAN'}
    if x['remaining']<1:return {'state':'OVER_BUDGET'}
    act={'URL':('PUBLIC','get_post_public'),'ACCOUNT':('ACCOUNT','lookup_profile'),'PAST':('FACE_PAST','match_past'),'COPY':('HASH','submit_hash')}.get(x['clue'])
    if not act or act[0] not in x['purposes']:return {'state':'REPLAN'}
    if x['clue']=='PAST' and not x['ready']:return {'state':'REPLAN'}
    if x['clue']=='COPY' and (x['site']!='SOCIAL' or x.get('type')=='IMPERSONATION'):return {'state':'REPLAN'}
    result=dict(site=x['site'],action=act[1],remaining=x['remaining'])
    if act[0]=='ACCOUNT' and x.get('alias'):result['alias']=x['alias']
    if act[0]=='PUBLIC' and x.get('service') and x.get('postId'):result.update(service=x['service'],postId=x['postId'])
    return result
