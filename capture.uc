'use strict';
import { readfile } from 'fs';
let a=json(readfile(ARGV[0])), b=json(readfile(ARGV[1]));
let t=b.cpu.total-a.cpu.total;
let c=t>0 ? 100.0*(t-(b.cpu.idle-a.cpu.idle))/t : null;
print(sprintf('%J\n',{epoch:b.epoch,cpu:c,ram:{available:b.ram.available,total:b.ram.total},volumes:b.volumes,clash:{running:b.clash.running}}));

