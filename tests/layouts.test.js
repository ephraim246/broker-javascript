import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ejs from "ejs";

test("shared user and admin layouts exist and expose the EJS body slot", function () {
  for (const path of ["views/layouts/dasht.ejs", "views/layouts/app.ejs", "views/layouts/base.ejs"]) {
    const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
    assert.match(source, /<%-\s*body\s*%>/, path + " must render the child page");
    assert.doesNotThrow(function () { ejs.compile(source, { filename: path }); }, path + " must compile");
  }
});

test("admin top navigation contains no unconverted PHP or Blade directives", function () {
  const source = readFileSync(new URL("../views/admin/topmenu.ejs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /<\?php|@php|@if|@endif|\$bgmenu/);
  assert.doesNotThrow(function () { ejs.compile(source, { filename: "views/admin/topmenu.ejs" }); });
});
