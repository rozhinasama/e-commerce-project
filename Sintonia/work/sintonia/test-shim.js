const map = new Map();
function element() {
  return {textContent:'',innerHTML:'',open:false,hidden:false,elements:{capacity:{value:'2'}},style:{},dataset:{},classList:{add(){},remove(){}},focus(){},setAttribute(){},
    addEventListener(){},querySelector(){return this;},showModal(){this.open=true;},close(){this.open=false;}};
}
const document = {querySelector(key){if (!map.has(key)) map.set(key,element());return map.get(key);},addEventListener(){}};
const location = {hash:''};
const history = {pushState(_a,_b,url){location.hash=url;}};
const window = {addEventListener(){},scrollTo(){}};
const localStorage = {items:new Map(),getItem(key){return this.items.get(key)||null;},setItem(key,value){this.items.set(key,value);}};
const setTimeout = () => 1;
const clearTimeout = () => {};
