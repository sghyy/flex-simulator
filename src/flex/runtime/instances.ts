import { minus, plus, type Point } from '../motion/gripper.ts'

/** All translations in robot-local XYZ millimetres. A nonexistent ID has not
 * arrived yet. A hidden item keeps its identity and its descendants. */
export type Placement = {slot?:string; parentId?:string; position:Point; offDeck:boolean; offsetId?:string; held?:boolean}
export type Branches = ReadonlyMap<string,Placement>
export class InstanceTree {
  private readonly nodes:Branches
  private readonly anchors:ReadonlyMap<string,Point>
  constructor(nodes:Branches=new Map(),anchors:ReadonlyMap<string,Point>=new Map()){
    this.nodes=nodes
    this.anchors=anchors
  }
  getInstance(id:string){return this.nodes.get(id)}
  getParent(id:string){
    const p=this.getInstance(id)
    return p?.held?'extension':p?.parentId??p?.slot
  }
  getChildren(id:string){
    return [...this.nodes.keys()].filter(child=>this.getParent(child)===id)
  }
  getAnchor(id:string){return this.anchors.get(id)}
  getWorldPose(id:string){return this.nodes.get(id)?.position??this.getAnchor(id)}
  getLocalPose(id:string) {
    const point=this.getWorldPose(id),parent=this.getParent(id)
    const origin=parent&&this.getWorldPose(parent)
    return point&&origin?minus(point,origin):point
  }
  attach(id:string,at:Placement) {
    if(this.nodes.has(id))throw Error('Duplicate instance '+id)
    return this.reparent(id,at)
  }
  detach(id:string) {
    const from=this.require(id)
    return this.reparent(id,{position:from.position,offDeck:true})
  }
  setVisibility(id:string,visible:boolean){
    return this.reparent(id,{...this.require(id),offDeck:!visible})
  }
  private require(id:string){
    const node=this.nodes.get(id)
    if(!node)throw Error('Unknown instance '+id)
    return node
  }
  reparent(id:string,change:Omit<Placement,'position'> & {position?:Point}){
    const old=this.nodes.get(id)
    const position=change.position??this.require(id).position
    if(!position.every(Number.isFinite))throw Error('Invalid scene pose')
    const to:Placement={...change,position}
    const seen=new Set([id])
    for(let parent=to.parentId;parent;parent=this.nodes.get(parent)?.parentId){
      if(seen.has(parent))throw Error('Cyclic object placement')
      seen.add(parent)
    }
    const next=new Map(this.nodes).set(id,to)
    if(old){
      const delta=minus(position,old.position)
      // Children keep their local offset even when the root goes off deck.
      const stack=[id]
      for(let i=0;i<stack.length;i++){
        for(const [child,item] of this.nodes)if(item.parentId===stack[i]){
          if(stack.includes(child))throw Error('Cyclic object placement')
          const owner=next.get(stack[i])!
          next.set(child,{...item,slot:owner.slot&&owner.slot+'+',position:plus(item.position,delta),offDeck:to.offDeck})
          stack.push(child)
        }
      }
    }
    return new InstanceTree(next,this.anchors)
  }
  snapshot(): Branches {return this.nodes}
}
