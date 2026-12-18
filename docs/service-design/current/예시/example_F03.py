"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    missing=sorted(k for k in ['ready','integrated','sameBuild','access','instructions','video','credits','permission','clean','replayed','screenshot','youtubePublic','videoLink','browserDemo','presenter','englishAll','throughJudging','representative','publicFiles'] if not x.get(k))
    if type(x.get('seconds')) not in (int,float) or x['seconds']<=0:missing.append('seconds')
    result=dict(build=x['build'],missing=sorted(missing),handoff=not missing,submitted=False)
    if type(x.get('seconds')) in (int,float) and x['seconds']>=120:result['warning']='videoLengthReview'
    return result
