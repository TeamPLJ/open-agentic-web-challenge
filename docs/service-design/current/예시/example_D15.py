"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    export='file' not in x
    f=dict(version=1,caseId=x.get('caseId'),requests=[{k:r.get(k) for k in ('site','requestId')} for r in x.get('entries',[])]) if export else x['file']
    if not isinstance(f,dict) or not isinstance(f.get('caseId'),str) or not f['caseId'].strip() or type(f.get('version')) is not int or not isinstance(f.get('requests'),list):return {'state':'INVALID'}
    if set(f)!={'version','caseId','requests'} or f['version']!=1 or not f['requests']:return {'state':'INVALID'}
    seen=set()
    for r in f['requests']:
        if not isinstance(r,dict) or not isinstance(r.get('requestId'),str) or not r['requestId'].strip() or set(r)!={'site','requestId'} or r['site'] not in ('SOCIAL','VIDEO') or not r['requestId']:return {'state':'INVALID'}
        pair=(r['site'],r['requestId'])
        if pair in seen:return {'state':'INVALID'}
        seen.add(pair)
    if export:return dict(file=f)
    return dict(caseId=f['caseId'],requests=f['requests'],active=False,remaining=0,restored=True)
