import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { manager, rules, plan, incoming, action, now } from "./fixtures";

test("visual planner renders finances, timeline, warnings, scenarios and the shared squad pitch", () => {
  const state = manager(); const scenario = plan([{ ...action(), chips: ["FREE_HIT"] }]);
  const data = { entryId: 1, manager: state, rules: rules(), players: [...state.players, incoming()], plans: [scenario], selected: scenario, context: null, squad: null, research: {}, fixtures: { fixturesByTeam: {}, gameweeks: [12, 13, 14, 15, 16, 17], defaultGameweek: 12, updatedAt: now.toISOString(), status: "CURRENT" }, evaluatedAt: now.toISOString(), nextGameweek: 12 };
  const code = `const React=require('react');const {renderToStaticMarkup}=require('react-dom/server');const Planner=require('./app/planner/workspace.tsx').default;console.log(renderToStaticMarkup(React.createElement(Planner,{initial:JSON.parse(process.argv[1])})));`;
  const html = execFileSync(process.execPath, ["--import", "tsx", "-e", code, JSON.stringify(data)], { encoding: "utf8" });
  assert.match(html, /Transfer Planner/); assert.match(html, /Free Hit squad/); assert.match(html, /revert next Gameweek/);
  assert.match(html, /Bank after moves/); assert.match(html, /Free transfers remaining/); assert.match(html, /Total planned hits/);
  assert.equal((html.match(/data-testid="squad-player-card"/g) ?? []).length, 15); assert.match(html, /data-testid="football-pitch"/);
  assert.match(html, /Plan transfer: Incoming 101/); assert.match(html, /Planned arrival/); assert.match(html, /Save plan/);
  assert.equal((html.match(/class="planner-substitution-icon"/g) ?? []).length, 15);
  assert.match(html, /aria-label="Substitute Incoming 101"/);
  const disclosures = [...html.matchAll(/<details class="panel planner-disclosure"([^>]*)>([\s\S]*?)<\/details>/g)];
  assert.equal(disclosures.length, 2, "finances and Gameweek controls are expandable");
  for (const [, attributes] of disclosures) assert.doesNotMatch(attributes, /\bopen\b/, "controls start collapsed");
  assert.match(disclosures[0][2], /<summary>.*Plan finances/);
  assert.match(disclosures[1][2], /<summary>.*GW12 controls/);
  assert.match(disclosures[1][2], /Save plan/);
  assert.match(disclosures[1][2], /Starting XI &amp; bench/);
  assert.match(disclosures[1][2], /aria-label="Starting goalkeeper"/);
  assert.match(disclosures[1][2], /aria-label="Outfield bench 3"/);
  assert.ok(html.indexOf(disclosures[1][0]) < html.indexOf('data-testid="football-pitch"'), "controls precede the full-width pitch");
  assert.match(html, /planner-finances"><summary>/, "saved financial details stay collapsed without clearing state");
  const css = readFileSync("app/globals.css", "utf8");
  const summaryStyles = css.match(/\.planner-summary \{([^}]*)\}/)?.[1] ?? "";
  assert.doesNotMatch(summaryStyles, /position:\s*(sticky|fixed)|z-index|(?:^|;)\s*top:/, "finances cannot float over the pitch");
  assert.match(css, /\.planner-main \{[^}]*grid-template-columns: minmax\(0,1fr\);/, "controls do not reserve a pitch sidebar");
});

test("existing My Squad still renders research links without planner callbacks", () => {
  const picks = manager().players.map(p => ({ fplPlayerId: p.id, playerName: p.name, webName: p.name, fplTeamId: p.teamId, teamName: p.teamName, currentPrice: p.marketPrice / 10, position: p.position, squadPosition: p.slot, multiplier: 1, isCaptain: p.captain, isViceCaptain: p.vice, benchOrder: p.slot > 11 ? p.slot - 11 : null, entityId: null, recentInsightCount: 0 }));
  const code = `const React=require('react');const {renderToStaticMarkup}=require('react-dom/server');const {SquadPitch}=require('./app/squad/squad-pitch.tsx');console.log(renderToStaticMarkup(React.createElement(SquadPitch,{picks:JSON.parse(process.argv[1]),fixtureCalendar:{fixturesByTeam:{},gameweeks:[],defaultGameweek:null,updatedAt:null,status:'UNAVAILABLE'}})));`;
  const html = execFileSync(process.execPath, ["--import", "tsx", "-e", code, JSON.stringify(picks)], { encoding: "utf8" });
  assert.equal((html.match(/data-testid="squad-player-card"/g) ?? []).length, 15); assert.match(html, /href="\/players\?/); assert.doesNotMatch(html, /Plan transfer:/);
  assert.doesNotMatch(html, /planner-substitution-icon/);
});
