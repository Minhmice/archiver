import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { migrate } from './db/migrate.js';
import { board } from './board.js';

test('board keeps placement order, original size and actor-specific reactions across shared assets', () => {
  const sql = new Database(':memory:');
  try {
    migrate(sql);
    sql.exec(`INSERT INTO projects(id,name,created_at,updated_at) VALUES('p','Board','0','0');
      INSERT INTO assets(id,project_id,media_hash,name,status,uploader_id,created_at,updated_at) VALUES('a','p','hash','Art','media_ready','u','0','0');
      INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,z_index,created_at,updated_at) VALUES
      ('b','p','a',0,0,10,10,1,'0','0'),('c','p','a',0,0,10,10,0,'1','1');
      INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,width,height,created_at) VALUES
      ('1','a','display','d',20,10,10,'0'),('2','a','original','o',90,10,10,'0');
      INSERT INTO reactions VALUES ('c','me','heart','0'),('c','other','heart','0'),('c','other','vote','0');
      INSERT INTO deletion_requests(id,project_id,item_id,actor_id,created_at) VALUES('d','p','c','me','0');`);
    const { items } = board(sql, 'p', { id: 'me', guest: true, projectId: 'p', role: 'client', name: 'Client' });
    assert.deepEqual(items.map(i => [i.id, i.fileSize, i.hearts, i.votes, i.hearted, i.voted, i.pendingDelete]), [
      ['c', 90, 2, 1, true, false, true], ['b', 90, 0, 0, false, false, false],
    ]);
  } finally { sql.close(); }
});

test('deltas include media-only changes and purges, never replay a different viewer or an expired cursor', () => {
  const sql = new Database(':memory:');
  const viewer = { id: 'me', guest: true, projectId: 'p', role: 'client' as const, name: 'Client' };
  try {
    migrate(sql);
    sql.exec(`INSERT INTO projects(id,name,created_at,updated_at) VALUES('p','Board','0','0');
      INSERT INTO assets(id,project_id,name,uploader_id,created_at,updated_at) VALUES('a','p','Art','u','0','0');
      INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES
      ('one','p','a',0,0,10,10,'0','0'),('two','p','a',100,0,10,10,'0','0');`);
    const first = board(sql, 'p', viewer);
    assert.deepEqual(board(sql, 'p', viewer, first.cursor).items, []);
    sql.exec(`UPDATE assets SET status='failed',error='offline' WHERE id='a';
      DELETE FROM board_items WHERE id='one'; INSERT INTO reactions VALUES('two','me','vote','0')`);
    const delta = board(sql, 'p', viewer, first.cursor);
    assert.equal(delta.baseCursor, first.cursor);
    assert.deepEqual(delta.removed, ['one']);
    assert.deepEqual(delta.items.map(item => [item.id, item.error, item.voted]), [['two', 'offline', true]]);
    const other = board(sql, 'p', { ...viewer, id: 'other' }, delta.cursor);
    assert.equal(other.baseCursor, undefined);
    assert.equal(other.items[0].voted, false);
    sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<4608)
      INSERT INTO board_changes(project_id,item_id) SELECT 'another','item' FROM n`);
    const recovered = board(sql, 'p', viewer, delta.cursor);
    assert.equal(recovered.baseCursor, undefined);
    assert.deepEqual(recovered.items, delta.items);
  } finally { sql.close(); }
});
