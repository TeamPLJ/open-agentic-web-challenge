"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if not x['consent'] or x['cookies'] or x['origin']!=x['approved'] or x['redirect'] not in ('',x['approved']):return {'state':'STOP','calls':0}
    found=[r for r in x['networks'] if r['name']==x['requested']]
    if len(found)!=1:return {'state':'INVALID'}
    from urllib.parse import urlsplit,urljoin
    path=found[0].get('hocon')
    stop={'state':'STOP','calls':0}
    if not isinstance(path,str) or not path.strip() or chr(92) in path or any(c.isspace() for c in path):return stop
    try:
        origin=urlsplit(x['approved'])
        url=urlsplit(urljoin(x['approved']+'/',path))
        if url.scheme!='https' or url.netloc!=origin.netloc or not url.hostname or url.username or origin.scheme!='https':return stop
    except ValueError:return stop
    return dict(network=found[0]['name'],definition=path)
