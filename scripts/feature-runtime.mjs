import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const filename = '../node_modules/@techstark/opencv-js/dist/opencv.js'
const sha256 = 'bd0c3e6448043de04f6a64a12cb7b759f78c3ab8f7c35c9f2e0f71c88bb17103'
const adapters = [
  [
    'function createNamedFunction(',
    'function extendError(',
    `
function createNamedFunction(name,body){
  const fn=function(...args){return body.apply(this,args)}
  Object.defineProperty(fn,"name",{value:makeLegalFunctionName(name),configurable:true})
  return fn
}`,
  ],
  [
    'function makeDynCaller(',
    'var fp;if(Module',
    `
function makeDynCaller(dynCall){
  return function(...args){return dynCall(rawFunction,...args)}
}`,
  ],
  [
    'function craftInvokerFunction(',
    'function heap32VectorToArray(',
    `
function craftInvokerFunction(humanName,types,classType,invoke,target){
  if(types.length<2)throwBindingError("Invalid invocation")
  const method=types[1]!==null && classType!==null
  const converters=types.slice(method?1:2)
  const needsStack=converters.some(type=>type.destructorFunction===undefined)
  return createNamedFunction(humanName,function(...args){
    if(args.length!==types.length-2)throwBindingError("Invalid argument count")
    if(method)args.unshift(this)
    const stack=needsStack?[]:null
    const converted=[]
    let value
    try{
      for(let i=0;i<args.length;i++)converted.push(converters[i].toWireType(stack,args[i]))
      value=invoke(target,...converted)
    }finally{
      if(stack)runDestructors(stack)
      else for(let i=0;i<converted.length;i++){
        const release=converters[i].destructorFunction
        if(release)release(converted[i])
      }
    }
    if(types[0].name!=="void")return types[0].fromWireType(value)
  })
}`,
  ],
  [
    'function __emval_get_method_caller(',
    'function __emval_get_property(',
    `
function __emval_get_method_caller(count,pointer){
  const types=__emval_lookupTypes(count,pointer)
  return __emval_addMethodCaller(function(handle,name,destructors,ptr){
    const values=[]
    let result
    try{
      for(let i=1;i<types.length;i++){
        const type=types[i]
        values.push(type.readValueFromPointer(ptr))
        ptr+=type.argPackAdvance
      }
      result=handle[name](...values)
    }finally{
      for(let i=0;i<values.length;i++)if(types[i+1].deleteObject)types[i+1].deleteObject(values[i])
    }
    if(!types[0].isVoid)return types[0].toWireType(destructors,result)
  })
}`,
  ],
]

export async function featureRuntime(useStatic = true) {
  const bytes = await readFile(new URL(filename, import.meta.url))
  if (createHash('sha256').update(bytes).digest('hex') !== sha256)
    throw Error('Unexpected OpenCV.js build')
  if (!useStatic) return bytes
  let source = bytes.toString('utf8')
  for (const [begin, end, code] of adapters) {
    const first = source.indexOf(begin)
    const last = source.indexOf(end)
    if (
      first < 0 ||
      last < first ||
      first !== source.lastIndexOf(begin) ||
      last !== source.lastIndexOf(end)
    )
      throw Error('Unexpected function boundary')
    source = source.slice(0, first) + code + '\n' + source.slice(last)
  }
  for (const token of ['new Function(', 'new_(Function', 'eval(', 'http://', 'https://']) {
    if (source.includes(token)) throw Error('Dynamic dependency')
  }
  return Buffer.from(source + '\n;')
}
