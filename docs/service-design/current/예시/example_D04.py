"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    import re
    m=re.fullmatch(r'https://(social|video)\.example/(PROFILE|PHOTO|VIDEO)/([0-9]+)(?:[?#].*)?',x['url'])
    if not m or (m[1]=='video')!=(m[2]=='VIDEO'):return {'state':'INVALID'}
    return dict(clue='URL',site=m[1].upper(),service=m[2],postId=m[3])
