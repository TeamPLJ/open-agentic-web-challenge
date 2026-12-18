"""python3 check.py P05 [구현.py] 또는 python3 check.py"""
from pathlib import Path
import importlib.util, sys, json
from copy import deepcopy
root=Path(__file__).parent
tasks=root/'작업별'
def load(f):return json.loads(f.read_text())
def check(i,solve):
    testfile=tasks/(i+'.json')
    obj=load(testfile)
    if obj['id']!=i:raise ValueError('작업 번호 불일치')
    if solve is None:
        path=root/'예시'/('example_'+i+'.py')
        spec=importlib.util.spec_from_file_location('sample',path)
        mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
        solve=mod.solve
    for num,test in enumerate(obj['tests'],1):
        actual=solve(deepcopy(test['input']))
        if json.dumps(actual,sort_keys=True)!=json.dumps(test['expected'],sort_keys=True):
            raise ValueError(f'{i} 시험 {num} 결과가 다릅니다. 실제 데이터는 출력하지 않습니다.')
    return len(obj['tests'])
if __name__=='__main__':
    arg=sys.argv[1:]; solve=None
    if len(arg)>1:
        spec=importlib.util.spec_from_file_location('impl',arg[1])
        mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);solve=mod.solve
    ids=[arg[0].upper()] if arg else [x['id'] for x in load(root/'연결.json')['tasks']]
    count=sum(check(i,solve) for i in ids)
    print(('사용자 구현' if solve else '예시 함수'),len(ids),'개 · 시험',count,'건 일치')
