const { test } = require("node:test");
const assert = require("node:assert/strict");
const { app } = require("../../app.config.json");
const {
  hostListQuery, hostGroupListQuery, hostsForGroupQuery, resolveHostScope,
  metricsQuery, analyticsQuery, cpuByHostQuery, memoryByHostQuery, networkByHostQuery,
} = require("./queries.ts");

test("host and host-group selectors use Smartscape host nodes", () => {
  assert.ok(app.scopes.some(scope => scope.name === "storage:smartscape:read"), "Smartscape host queries require app permission");
  for (const query of [hostListQuery(), hostGroupListQuery(), hostsForGroupQuery(['group"one'])]) {
    assert.match(query, /smartscapeNodes HOST/);
    assert.doesNotMatch(query, /dt\.entity\.|entityAttr\(|entityName\(/);
  }
  assert.match(hostGroupListQuery(), /collectDistinct\(dt\.host_group\.id\)/);
  assert.ok(hostsForGroupQuery(['group"one']).includes('matchesValue(dt.host_group.id, "group\\"one")'));
});

test("selected groups and hosts cannot fall back to an unfiltered query", () => {
  assert.deepEqual(resolveHostScope([], [], [], false), { hosts: [], ready: true });
  assert.equal(resolveHostScope(["group"], [], [], false).ready, false);
  assert.equal(resolveHostScope(["group"], [], [], true).ready, false);
  assert.deepEqual(resolveHostScope(["group"], [], ["host-a", "host-b"], true), { hosts: ["host-a", "host-b"], ready: true });
  assert.deepEqual(resolveHostScope([], ["host-b"], ["host-a", "host-b"], true), { hosts: ["host-b"], ready: true });
  assert.equal(resolveHostScope([], ["missing"], ["host-a"], true).ready, false);
  assert.equal(resolveHostScope([], ["host-a", "missing"], ["host-a"], true).ready, false);
});

test("all host metric queries filter using Smartscape IDs and retain valid empty filters", () => {
  for (const build of [metricsQuery, analyticsQuery, cpuByHostQuery, memoryByHostQuery, networkByHostQuery]) {
    const query = build(['host"one'], 10);
    assert.match(query, /dt\.smartscape\.host in \[\s*smartscapeNodes HOST/);
    assert.ok(query.includes('matchesValue(name, "host\\"one")'));
    assert.doesNotMatch(query, /dt\.entity\.host|entityName\(/);
    assert.doesNotMatch(build([], 10), /,\s*,/);
  }
});

test("host tables resolve names using their Smartscape host dimension", () => {
  for (const build of [cpuByHostQuery, memoryByHostQuery, networkByHostQuery]) {
    const query = build([], 10);
    assert.match(query, /by:\{dt\.smartscape\.host\}/);
    assert.match(query, /`Host Name` = coalesce\(getNodeName\(dt\.smartscape\.host\), toString\(dt\.smartscape\.host\)\)/);
    assert.match(query, /\| limit 10/);
  }
});
