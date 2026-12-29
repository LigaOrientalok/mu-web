import { Schema, type, MapSchema } from '@colyseus/schema';

export class PlayerState extends Schema {
  @type('string') id = '';
  @type('string') name = '';
  @type('string') classId = '';
  @type('int32') level = 1;
  @type('int32') exp = 0;
  @type('int32') hp = 0;
  @type('int32') maxHp = 0;
  @type('int32') mp = 0;
  @type('int32') maxMp = 0;
  @type('int32') gold = 0;
  @type('int32') statPoints = 0;
  @type('int32') str = 0;
  @type('int32') agi = 0;
  @type('int32') vit = 0;
  @type('int32') ene = 0;
  @type('float32') x = 0;
  @type('float32') z = 0;
  @type('float32') rotation = 0;
  @type('string') targetId = '';
  @type('string') anim = 'idle';
  @type('boolean') moving = false;
  @type('boolean') dead = false;
  @type('float32') shieldRatio = 0;
}

export class NpcState extends Schema {
  @type('string') id = '';
  @type('string') name = '';
  @type('string') type = '';
  @type('float32') x = 0;
  @type('float32') z = 0;
  @type('float32') rotation = 0;
  @type('string') anim = 'idle';
}

export class MonsterState extends Schema {
  @type('string') id = '';
  @type('string') defId = '';
  @type('string') name = '';
  @type('int32') level = 1;
  @type('int32') hp = 0;
  @type('int32') maxHp = 0;
  @type('float32') x = 0;
  @type('float32') z = 0;
  @type('float32') homeX = 0;
  @type('float32') homeZ = 0;
  @type('float32') rotation = 0;
  @type('boolean') dead = false;
  @type('string') anim = 'idle';
  @type('boolean') training = false;
  @type('boolean') isBoss = false;
  @type('string') element = 'physical';
  @type('float32') displayScale = 1;
}

export class DropState extends Schema {
  @type('string') id = '';
  @type('string') itemId = '';
  @type('float32') x = 0;
  @type('float32') z = 0;
}

export class PortalState extends Schema {
  @type('string') id = '';
  @type('string') name = '';
  @type('float32') x = 0;
  @type('float32') z = 0;
  @type('string') targetMap = '';
}

export class WorldState extends Schema {
  @type('string') mapId = '';
  @type('string') mapName = '';
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
  @type({ map: MonsterState }) monsters = new MapSchema<MonsterState>();
  @type({ map: DropState }) drops = new MapSchema<DropState>();
  @type({ map: PortalState }) portals = new MapSchema<PortalState>();
  @type({ map: NpcState }) npcs = new MapSchema<NpcState>();
}
