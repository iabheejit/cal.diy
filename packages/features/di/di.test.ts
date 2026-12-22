import { describe, expect, it } from "vitest";
import { bindModuleToClassOnToken, createContainer, createModule } from "./di";

class NoDeps {
  value = 1;
}

describe("bindModuleToClassOnToken", () => {
  it("binds a class whose constructor takes no arguments", () => {
    const token = Symbol("NoDeps");
    const moduleToken = Symbol("NoDepsModule");
    const loadModule = bindModuleToClassOnToken({
      module: createModule(),
      moduleToken,
      token,
      classs: NoDeps,
    });
    const container = createContainer();
    loadModule(container);
    expect(container.get<NoDeps>(token)).toBeInstanceOf(NoDeps);
  });

  it("still refuses a class that needs dependencies when none are given", () => {
    class NeedsDeps {
      constructor(readonly deps: { a: string }) {}
    }
    expect(() =>
      bindModuleToClassOnToken({
        module: createModule(),
        moduleToken: Symbol("m"),
        token: Symbol("t"),
        // @ts-expect-error a class with constructor arguments must provide dep or depsMap
        classs: NeedsDeps,
      })
    ).toThrow("Must provide either");
  });
});
