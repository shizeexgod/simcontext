import { SnapshotAdapter } from './snapshot.js';
import { parseManifest } from '../project/manifest.js';
const manifest={
  manifestVersion:1,project:{id:'demo-project',name:'SimContext SDK synthetic example',sdkVersion:'demo-0.2.0',example:true},
  resources:[
    {id:'demo-world',kind:'shared',version:'0.2.0',dependencies:[],description:'Synthetic world settings; no game assets.'},
    {id:'demo-server',kind:'server-script',version:'0.2.0',dependencies:['demo-world'],description:'Example server resource metadata.'},
    {id:'demo-ui',kind:'client-ui',version:'0.2.0',dependencies:['demo-server'],description:'Example client UI metadata.'},
  ],
  documentation:[
    {id:'quickstart',language:'en',title:'Demo quickstart',excerpt:'Connect the local MCP stdio process and request project information. Synthetic project, not a running server.'},
    {id:'resources',language:'en',title:'Demo resources',excerpt:'Inspect project resource metadata and dependency graph using known manifest identifiers.'},
    {id:'config',language:'en',title:'Demo configuration',excerpt:'The demo project policy chooses tickRate 10–60 and maxPlayers 1–128, not actual SimContext limits.'},
    {id:'quickstart',language:'ru',title:'Быстрый старт демо',excerpt:'Подключите локальный MCP и запросите сведения о синтетическом проекте.'},
    {id:'resources',language:'ru',title:'Ресурсы демо',excerpt:'Используйте идентификаторы ресурсов и проанализируйте граф зависимостей.'},
    {id:'config',language:'ru',title:'Настройки демо',excerpt:'Пределы настроек примера не являются ограничениями SimContext.'},
  ],
  config:{name:'demo',tickRate:20,maxPlayers:32,resources:['demo-world','demo-server','demo-ui']},
  policy:{tickRate:{min:10,max:60},maxPlayers:{min:1,max:128}},
};
export class DemoAdapter extends SnapshotAdapter {
  constructor(){super(parseManifest(Buffer.from(JSON.stringify(manifest))),'synthetic-demo');}
}
