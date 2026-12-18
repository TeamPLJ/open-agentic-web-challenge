"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    missing=sorted(k for k in ['ready','integrated','sameBuild','access','instructions','video','credits','permission','clean','replayed','screenshot','youtubePublic','videoLink','browserDemo','presenter','englishAll','throughJudging','representative','publicFiles'] if not x.get(k))
    if type(x.get('seconds')) not in (int,float) or x['seconds']<=0:missing.append('seconds')
    result=dict(build=x['build'],missing=sorted(missing),handoff=not missing,submitted=False)
    if type(x.get('seconds')) in (int,float) and x['seconds']>=120:result['warning']='videoLengthReview'
    return result
