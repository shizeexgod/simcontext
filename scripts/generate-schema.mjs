import { writeFileSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { Manifest } from '../dist/index.js';
const schema=z.toJSONSchema(Manifest,{io:'input',target:'draft-2020-12'});
const generated=JSON.stringify(schema,null,2)+'\n';
const dest=new URL('../schemas/project-manifest.v1.json',import.meta.url);
if(process.argv[2]==='--check') assert.equal(readFileSync(dest,'utf8'),generated,'Schema drift: regenerate and review.');
else writeFileSync(dest,generated);
