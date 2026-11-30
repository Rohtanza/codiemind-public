# Mapping audit: rater packet

Read `PROTOCOL.md` first. Work alone and do not discuss any item with the other rater until both sheets are locked. For each item, record your answers in your own sheet (`sheets/rater1.csv` or `sheets/rater2.csv`). Practice items P1 to P3 are discussed together first and are not scored.

Answer codes (full definitions in `PROTOCOL.md` §4):

- Q1_mapping: F faithful, N narrower, B broader, X different or both, U rule too unclear to judge
- Q2_examples: Y both example labels are right under the rule, N at least one is wrong, U unsure
- Q3_confidence: 1 low, 2 medium, 3 high

---

# Practice items (not scored)

## P1

**Rule (developer's text, verbatim):** Use playwright for testing.

**What the checker looks at (governed construct):** A test definition in a source file: a call to a test-framework entry point (test / it / describe / test.describe, etc.) together with the binding that provides it. Each such test-framework binding (imported, required, or ambient global) is one instance.

**How the checker decides (interpretation):** The rule 'Use playwright for testing' governs code that defines tests. A file is SATISFIED when it contains tests and every test-framework entry point it uses (test, it, describe, expect, hooks) is bound to a Playwright package (@playwright/test or a @playwright/* test package such as @playwright/experimental-ct-react), whether via ESM import, aliased import (test as base, then base.extend) or CommonJS require. It is VIOLATED when any test is defined through another framework: Jest, Vitest, Mocha/Chai, node:test, Cypress, Jasmine, etc., including when the entry points are unimported ambient globals (describe/it/test/expect resolved to @types/jest or vitest/globals rather than Playwright, since Playwright exposes no globals), and including a file that mixes Playwright with another runner. Using puppeteer for browser automation inside a non-Playwright runner is a violation. A file that defines no tests (plain library code) is NOT_APPLICABLE. Deciding which framework an identifier like `test` or `describe` is bound to requires binding/import resolution, hence T3.

**Example the checker labels SATISFIED:**

```typescript
import { test, expect } from '@playwright/test';

test('homepage has title', async ({ page }) => {
  await page.goto('https://example.com/');
  await expect(page).toHaveTitle(/Example/);
});

test('get started link navigates', async ({ page }) => {
  await page.goto('https://example.com/');
  await page.getByRole('link', { name: 'More information' }).click();
  await expect(page).toHaveURL(/iana/);
});
```

**Example the checker labels VIOLATED:**

```typescript
import { describe, it, expect } from '@jest/globals';
import { formatPrice } from '../src/formatPrice';

describe('formatPrice', () => {
  it('formats whole numbers', () => {
    expect(formatPrice(5)).toBe('$5.00');
  });

  it('rounds to two decimals', () => {
    expect(formatPrice(1.005)).toBe('$1.01');
  });
});
```

<sub>R11_35, tier T3</sub>

---

## P2

**Rule (developer's text, verbatim):** Prefer `@injectable` annotations over direct `getIt` calls.

**What the checker looks at (governed construct):** One instance per dependency-acquisition site in the file: (a) each class decorated with `@injectable()` (receives dependencies by constructor injection; conforming), and (b) each call that resolves a dependency through the `getIt` service locator, i.e. a call to, or a method call on, a binding imported/required as the export `getIt` from the project's DI container module (whatever local alias it is bound to); calls to unrelated local functions or variables that merely happen to be named `getIt` are not instances.

**How the checker decides (interpretation):** The rule asks that dependencies be supplied through decorator-driven constructor injection (`@injectable()` from tsyringe/inversify) rather than pulled from the `getIt` service locator. A file is VIOLATED if it contains any call that goes through the service-locator binding (`getIt<T>()`, `getIt.get<T>(...)`, or the same through an aliased import such as `import { getIt as locator }`), even if the file also has `@injectable` classes. It is SATISFIED if it has at least one `@injectable` class and no service-locator call. Mentions of `getIt` in comments or strings, and calls to a locally declared function named `getIt` that is not bound to the DI container, do not count. Files with neither injectable classes nor locator calls are NOT_APPLICABLE. Because the identity of `getIt` depends on its binding (import vs local declaration vs alias), the rule is T3.

**Example the checker labels SATISFIED:**

```typescript
import { injectable } from "tsyringe";
import { UserRepository } from "@/data/UserRepository";
import { Logger } from "@/core/Logger";

@injectable()
export class UserService {
  constructor(
    private readonly repo: UserRepository,
    private readonly logger: Logger,
  ) {}

  async findUser(id: string) {
    this.logger.info(`Loading user ${id}`);
    return this.repo.byId(id);
  }
}
```

**Example the checker labels VIOLATED:**

```typescript
import { getIt } from "@/di/container";
import { UserRepository } from "@/data/UserRepository";

export class UserService {
  private readonly repo = getIt.get<UserRepository>(UserRepository);

  async findUser(id: string) {
    return this.repo.byId(id);
  }
}
```

<sub>R38_129, tier T3</sub>

---

## P3

**Rule (developer's text, verbatim):** Test classes are named `Test<Class>`.

**What the checker looks at (governed construct):** A test class: a class declaration (or named class expression) that (a) carries a test-suite decorator (@suite, @Suite, @TestSuite, @testSuite, with or without call arguments), or (b) has at least one member carrying a test decorator (@test, @Test, or a member access/call of them such as @test.skip, @Test()), or (c) whose own name marks it as a test container: it ends in Test, Tests or Spec, or starts with the word Test (Test followed by an uppercase letter or underscore). Each such class is one instance.

**How the checker decides (interpretation):** The rule is the xUnit/pytest-style convention that a class holding tests is named Test followed by the PascalCase name of the class (or unit) under test. A test class conforms iff its identifier matches ^Test[A-Z][A-Za-z0-9]*$. Suffix forms (CalculatorTest, PaymentGatewayTests, CartServiceSpec), names with no Test marker at all (EmailValidation, OrderTotalsChecks) when the class is identified as a test class by decorators, and malformed prefixes such as Test_MergeSort violate. Non-test classes in the same file (fixtures, fakes, helpers, production classes) are not governed, and a class like TestimonialCard is not a test class because Test is not followed by an uppercase letter or underscore and it has no test decorators. Functional test files (describe/it blocks, no test class) are NOT_APPLICABLE. Text in comments or string/template literals that looks like a class declaration is not an instance. A file with several test classes is VIOLATED if any one is misnamed.

**Example the checker labels SATISFIED:**

```typescript
import { suite, test } from "@testdeck/mocha";
import { expect } from "chai";
import { Calculator } from "../src/calculator";

@suite
class TestCalculator {
  private calc = new Calculator();

  @test
  addsTwoNumbers() {
    expect(this.calc.add(2, 3)).to.equal(5);
  }

  @test
  dividesByNonZero() {
    expect(this.calc.divide(10, 2)).to.equal(5);
  }
}
```

**Example the checker labels VIOLATED:**

```typescript
import { suite, test } from "@testdeck/mocha";
import { expect } from "chai";
import { Calculator } from "../src/calculator";

@suite
class CalculatorTest {
  private calc = new Calculator();

  @test
  multiplies() {
    expect(this.calc.multiply(4, 5)).to.equal(20);
  }
}
```

<sub>R8_15, tier T2</sub>

---

# Audit items

## A01

**Rule (developer's text, verbatim):** Use camelCase for JavaScript/TypeScript variables and functions.

**What the checker looks at (governed construct):** Every binding name the code itself declares for a variable or function: identifiers bound by var/let/const declarators (including every name bound inside object/array destructuring patterns, for-loop and for-of/in heads), names of function declarations, generator/async function declarations and named function expressions, function/arrow/method parameters (including destructured parameter bindings), and catch-clause parameters. Not governed: object property keys, class/interface/type/enum names and enum members, class method and property names, and imported bindings.

**How the checker decides (interpretation):** A declared variable or function name conforms if it is camelCase: after stripping any leading underscores or dollar signs it starts with a lowercase letter and contains no underscores or hyphens (digits and further capital letters are allowed, e.g. userId, parseHtml2). snake_case (retry_count), PascalCase (GetUserName) and any lowercase name containing an underscore violate. One edge exception follows the common constant convention: a const binding written entirely in SCREAMING_SNAKE_CASE (DEFAULT_TIMEOUT_MS) is accepted as a constant, not a violation. Names that are not declared by the code (property keys like first_name in an object literal, type fields, names that only appear in strings or comments) are not instances, so snake_case there does not violate. A file whose only declarations are types, interfaces and enums is NOT_APPLICABLE. A file is SATISFIED if it declares at least one governed binding and all conform, VIOLATED if any one does not.

**Example the checker labels SATISFIED:**

```typescript
const maxRetries = 3;
let attemptCount = 0;

function shouldRetry(statusCode: number): boolean {
  return statusCode >= 500 && attemptCount < maxRetries;
}

export function recordAttempt(): number {
  attemptCount += 1;
  return attemptCount;
}
```

**Example the checker labels VIOLATED:**

```typescript
const apiBase = "https://example.com";
let retry_count = 0;

export async function loadOrders(): Promise<unknown[]> {
  retry_count++;
  const res = await fetch(`${apiBase}/orders`);
  return res.json();
}
```

<sub>R15_14, tier T2</sub>

---

## A02

**Rule (developer's text, verbatim):** Optimize images with next/image

**What the checker looks at (governed construct):** A JSX element that renders an image: either an intrinsic <img> element, or a component element (any name) whose tag identifier is bound to an imported image component (the default export of 'next/image' or an image component from another library).

**How the checker decides (interpretation):** The rule asks that images be rendered through Next.js's optimized Image component. Each JSX image element in a file is one instance. An instance conforms if its tag identifier resolves to the default import of the module 'next/image', under any local name (Image, NextImage, Img). An instance violates if it is an intrinsic <img> element (including one inside <picture>), or a component whose binding resolves to a different image component (e.g. react-bootstrap/Image, antd's Image), even when it is named Image. A file with no image-rendering JSX elements is NOT_APPLICABLE. The tag name alone is insufficient: 'Image' may be bound to a non-Next library and next/image may be aliased, so deciding conformance requires resolving the binding of the tag identifier to its import declaration.

**Example the checker labels SATISFIED:**

```typescript
import Image from "next/image";

export default function Hero() {
  return (
    <section className="hero">
      <Image src="/hero.jpg" alt="Mountain view" width={1200} height={600} priority />
      <h1>Welcome</h1>
    </section>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
export default function Hero() {
  return (
    <section className="hero">
      <img src="/hero.jpg" alt="Mountain view" width={1200} height={600} />
      <h1>Welcome</h1>
    </section>
  );
}
```

<sub>R74_228, tier T3</sub>

---

## A03

**Rule (developer's text, verbatim):** No console.log or debug code left.

**What the checker looks at (governed construct):** A diagnostic-output site: each call of a method on a value of the runtime's built-in Console type (the global `console`, reached directly, via globalThis, or through any alias/parameter typed Console), and each `debugger` statement.

**How the checker decides (interpretation):** The rule forbids leftover debugging output. A call on the built-in Console object conforms only when it is legitimate error/warning reporting: `console.error` and `console.warn`. Every other Console method (log, debug, info, trace, dir, table, time/timeEnd/timeLog, count, group) is debug code and violates, as does any `debugger` statement. Whether a receiver is the built-in console is decided by binding and type, not by spelling: a parameter typed `Console` that is passed `console` is the built-in console, so `sink.log(...)` violates; a local parameter named `console` whose type is an application-defined interface (e.g. an in-game console UI) is not the built-in Console, so its `.log` calls are neither instances nor violations. Calls to application loggers (e.g. an imported `logger.info`) are not instances. A file with no Console calls and no debugger statements is NOT_APPLICABLE; a file whose only instances are console.error/console.warn is SATISFIED.

**Example the checker labels SATISFIED:**

```typescript
export async function loadConfig(path: string): Promise<Record<string, unknown>> {
  try {
    const res = await fetch(path);
    if (!res.ok) {
      throw new Error(`Failed to load config: ${res.status}`);
    }
    return (await res.json()) as Record<string, unknown>;
  } catch (err) {
    console.error("Config load failed", err);
    return {};
  }
}
```

**Example the checker labels VIOLATED:**

```typescript
interface CartItem {
  price: number;
  quantity: number;
}

export function cartTotal(items: CartItem[]): number {
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  console.log("cart total", total);
  return Math.round(total * 100) / 100;
}
```

<sub>R29_131, tier T3</sub>

---

## A04

**Rule (developer's text, verbatim):** Use VS Code configuration API with proper defaults and validation

**What the checker looks at (governed construct):** One call of the method `get` on a receiver whose type is `vscode.WorkspaceConfiguration` (the object returned by `workspace.getConfiguration(...)` imported from the 'vscode' module, whether chained directly, held in a variable, passed as a typed parameter, or reached through an aliased/namespace/require import). Calls of `get` on any other receiver (Map, user-defined classes, local functions that happen to be named getConfiguration) are not instances.

**How the checker decides (interpretation):** The rule asks that reads of VS Code settings go through the configuration API with a proper default and with validation rather than blind trust. I read 'proper defaults' as the decidable core: every `WorkspaceConfiguration.get(key, ...)` call must pass the second, default-value argument, so the call can never yield undefined; a fallback applied afterwards (`?? 5000`) does not count because the API's own default parameter was not used. I read 'validation' negatively and decidably: the value returned by `get` must not be type-asserted on the spot (the get call itself as the operand of an `as T` / `<T>` assertion or a non-null `!` assertion), because an assertion replaces validation with a claim; asserting a value later, after it has been checked (e.g. `includes(value) ? (value as Mode) : 'auto'`), is fine. Whether the subsequent validation logic is semantically adequate is not judged. A file is SATISFIED when it has at least one governed get call and every one passes a default and is not directly asserted; VIOLATED when any governed get call lacks a default or is directly asserted; NOT_APPLICABLE when it has no get call on a WorkspaceConfiguration (e.g. a command-only extension, or only Map.get calls). Deciding which `get` calls are governed requires knowing the receiver's type/binding back to the 'vscode' import, which is why the rule is T3: a syntactic query cannot distinguish `cache.get(k)` or a user class's `getConfiguration(name).get(k)` from a real configuration read.

**Example the checker labels SATISFIED:**

```typescript
import * as vscode from 'vscode';

export function getTabSize(): number {
  const cfg = vscode.workspace.getConfiguration('formatterPlus');
  const raw = cfg.get<number>('tabSize', 4);
  if (!Number.isInteger(raw) || raw < 1 || raw > 16) {
    return 4;
  }
  return raw;
}
```

**Example the checker labels VIOLATED:**

```typescript
import * as vscode from 'vscode';

export function getRequestTimeout(): number {
  const cfg = vscode.workspace.getConfiguration('restRunner');
  const timeout = cfg.get<number>('timeout');
  return timeout ?? 5000;
}
```

<sub>R96_3, tier T3</sub>

---

## A05

**Rule (developer's text, verbatim):** Use lucide-react for icons.

**What the checker looks at (governed construct):** An icon component referenced as a value in the unit: every binding that resolves to an icon component or icon definition (imported via import/require from an icon package such as lucide-react, react-icons, @heroicons/react, @fortawesome/*, @mui/icons-material, @tabler/icons-react, phosphor, react-feather, @radix-ui/react-icons, @iconify/react) and is rendered in JSX, passed to createElement, or stored as an icon value.

**How the checker decides (interpretation):** The rule requires that icons come from lucide-react. A unit is SATISFIED when it uses at least one icon and every icon value it uses resolves to an export of lucide-react (named, aliased or namespace import; the binding name is irrelevant). It is VIOLATED when any icon value resolves to another icon library (including Font Awesome icon definitions passed to FontAwesomeIcon, and require() imports), even if lucide icons are also present. It is NOT_APPLICABLE when no icon is used. Edge decisions: comments and strings mentioning other libraries are not instances; a binding imported from another icon package that resolves to a TYPE (e.g. IconType, IconBaseProps) and is used only in type positions is not an icon and does not violate, so the decision depends on what each imported binding resolves to, not merely on the module specifier text.

**Example the checker labels SATISFIED:**

```typescript
import { Save, Trash2 } from "lucide-react";

export function EditorActions({ onSave, onDelete }: { onSave: () => void; onDelete: () => void }) {
  return (
    <div className="flex gap-2">
      <button onClick={onSave}>
        <Save className="h-4 w-4" /> Save
      </button>
      <button onClick={onDelete}>
        <Trash2 className="h-4 w-4" /> Delete
      </button>
    </div>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
import { FaGithub, FaTwitter } from "react-icons/fa";

export function SocialLinks() {
  return (
    <footer className="flex gap-4">
      <a href="https://github.com/acme" aria-label="GitHub">
        <FaGithub size={20} />
      </a>
      <a href="https://twitter.com/acme" aria-label="Twitter">
        <FaTwitter size={20} />
      </a>
    </footer>
  );
}
```

<sub>R71_19, tier T3</sub>

---

## A06

**Rule (developer's text, verbatim):** Use interfaces for all data structures

**What the checker looks at (governed construct):** A named type declaration that describes an object-shaped data structure: an `interface` declaration, or a `type` alias declaration whose aliased type is an object type literal (`type X = { ... }`, including generic aliases and aliases nested in namespaces/modules). Type aliases for unions, primitives, functions, tuples etc. are not instances.

**How the checker decides (interpretation):** The rule asks that object-shaped data structures be declared with `interface` rather than with a `type` alias to an object literal type. Each interface declaration (anywhere in the file, including inside namespaces or `declare global`) is a conforming instance; each type alias declaration whose right-hand side is an object type literal `{ ... }` is a non-conforming instance. Type aliases whose body is not an object type literal (string-literal unions, function types, primitives) are not data-structure declarations and are ignored, so a file with only such aliases and no interfaces is NOT_APPLICABLE. Inline anonymous object type annotations, classes, and runtime object literals are out of scope. Text that merely looks like a type alias inside a string, template literal or comment is not an instance. A file is SATISFIED if it has at least one interface and no object-literal type alias, VIOLATED if it has any object-literal type alias, NOT_APPLICABLE if it has neither.

**Example the checker labels SATISFIED:**

```typescript
export interface User {
  id: number;
  name: string;
  email: string;
}

export function greet(user: User): string {
  return `Hello, ${user.name}`;
}
```

**Example the checker labels VIOLATED:**

```typescript
export type Product = {
  sku: string;
  price: number;
  inStock: boolean;
};

export function total(items: Product[]): number {
  return items.reduce((sum, p) => sum + p.price, 0);
}
```

<sub>R2_142, tier T2</sub>

---

## A07

**Rule (developer's text, verbatim):** Prefer composition over inheritance.

**What the checker looks at (governed construct):** A class declaration or class expression (ClassDeclaration / ClassExpression node). Each class is one instance.

**How the checker decides (interpretation):** The rule is read as: classes must not use implementation inheritance. A class conforms when it has no `extends` heritage clause; it may implement interfaces (`implements`), hold collaborators as fields or constructor parameters, or use helper functions. A class violates when it has an `extends` clause, whatever the base: a user class, an abstract class, a framework base such as React.Component, a built-in such as Error, or a mixin-produced base (including anonymous class expressions `class extends Base`). Interface `extends` is type composition, not class inheritance, and is neither an instance nor a violation; generic constraints such as `<T extends X>` are not inheritance. Files with no class at all are NOT_APPLICABLE, even if they compose functions. Prototype manipulation (Object.create, setPrototypeOf) is out of scope. Mentions of `extends` in comments, strings or template literals are not code and do not count.

**Example the checker labels SATISFIED:**

```typescript
interface Logger {
  log(message: string): void;
}

class ConsoleLogger implements Logger {
  log(message: string): void {
    console.log(`[app] ${message}`);
  }
}

class OrderService {
  constructor(private readonly logger: Logger) {}

  placeOrder(id: string): void {
    this.logger.log(`placing order ${id}`);
  }
}

export const service = new OrderService(new ConsoleLogger());
```

**Example the checker labels VIOLATED:**

```typescript
abstract class Animal {
  constructor(protected name: string) {}
  abstract speak(): string;
}

export class Dog extends Animal {
  speak(): string {
    return `${this.name} barks`;
  }
}
```

<sub>R72_62, tier T2</sub>

---

## A08

**Rule (developer's text, verbatim):** Import Order: External dependencies (npm packages), Models (`@/models/`), Shared utilities (`@/shared/`), Module-specific imports (`@/modules/`), Relative imports (`./`, `../`).

**What the checker looks at (governed construct):** The sequence of top-level static ES import declarations (ImportDeclaration nodes, including `import type`) in one source file. Each declaration is classified by its module specifier: external package (any specifier not starting with '.', '/' or '@/', including scoped packages like '@nestjs/common' and node builtins like 'node:fs'), models ('@/models/...'), shared ('@/shared/...'), modules ('@/modules/...'), relative ('./' or '../'). A file with at least one import declaration is an instance.

**How the checker decides (interpretation):** The rule fixes a group order: external < @/models/ < @/shared/ < @/modules/ < relative. A file is SATISFIED when, reading its import declarations in source order, the group rank never decreases (groups may be skipped, and several imports may share a group in any internal order). It is VIOLATED when any import declaration has a lower group rank than some earlier import declaration in the same file. It is NOT_APPLICABLE when the file has no import declarations. Only real ImportDeclaration nodes count: text that looks like an import inside comments or string/template literals is ignored, dynamic import() calls and require() calls are not import declarations, and export-from re-exports are not governed. A declaration split over several lines is one declaration classified by its specifier. Scoped npm packages ('@scope/pkg') are external, not alias imports; only the literal '@/' prefix denotes the project alias. Specifiers under other '@/' aliases not named by the rule are unclassified and do not affect the verdict (none of the fixtures use them).

**Example the checker labels SATISFIED:**

```typescript
import express, { Request, Response } from 'express';
import { z } from 'zod';
import { User } from '@/models/user';
import type { Order } from '@/models/order';
import { logger } from '@/shared/logger';
import { OrderService } from '@/modules/orders/order.service';
import { validateBody } from './middleware';
import { config } from '../config';

const router = express.Router();
const service = new OrderService(config.db);

const createSchema = z.object({ userId: z.string(), total: z.number() });

router.post('/orders', validateBody(createSchema), async (req: Request, res: Response) => {
  const user: User = await service.findUser(req.body.userId);
  const order: Order = await service.create(user, req.body.total);
  logger.info(`order ${order.id} created`);
  res.status(201).json(order);
});

export default router;
```

**Example the checker labels VIOLATED:**

```typescript
import { User } from '@/models/user';
import { hashPassword } from './crypto';
import bcrypt from 'bcrypt';

export async function verify(user: User, plain: string): Promise<boolean> {
  const candidate = await hashPassword(plain);
  return bcrypt.compare(candidate, user.passwordHash);
}
```

<sub>R10_35, tier T2</sub>

---

## A09

**Rule (developer's text, verbatim):** Don't leave blank lines within a function.

**What the checker looks at (governed construct):** A function body with a block: the source lines strictly between the opening '{' and closing '}' of any function declaration, function expression, generator, arrow function with a block body, class method, constructor, getter/setter, or object method. Concise-body arrow functions with no braces and empty bodies contribute no interior lines but still count as instances.

**How the checker decides (interpretation):** The rule forbids empty (whitespace-only) source lines inside a function body. A unit is VIOLATED if any function body (including nested functions/callbacks, and including lines inside nested blocks or object literals within the body) contains a whitespace-only line of source layout. Blank lines between top-level statements, between class members, inside interfaces, type declarations, or top-level object literals are outside any function and are allowed. Comment lines are not blank. Newlines that are part of a string or template-literal value are string content, not source layout, so an empty line inside a multi-line template literal does not violate the rule. A file with no functions at all is NOT_APPLICABLE; a file with at least one function and no blank lines inside any function body is SATISFIED.

**Example the checker labels SATISFIED:**

```typescript
export function sumPrices(items: { price: number; qty: number }[]): number {
  let total = 0;
  for (const item of items) {
    total += item.price * item.qty;
  }
  return total;
}

export function formatTotal(total: number): string {
  const rounded = Math.round(total * 100) / 100;
  return `$${rounded.toFixed(2)}`;
}
```

**Example the checker labels VIOLATED:**

```typescript
export function normalizeEmail(input: string): string {
  const trimmed = input.trim();

  const lower = trimmed.toLowerCase();
  return lower;
}
```

<sub>R72_34, tier T2</sub>

---

## A10

**Rule (developer's text, verbatim):** Use react-native-svg-charts for time distribution.

**What the checker looks at (governed construct):** A rendered chart component (JSX element) whose binding resolves to a value export of a charting library (react-native-svg-charts, react-native-chart-kit, victory/victory-native, recharts, react-native-gifted-charts, ...), used to plot time/duration distribution data. Each such JSX element is one instance; type-only imports from charting libraries and non-chart code are not instances.

**How the checker decides (interpretation):** The rule asks that time-distribution charts be drawn with react-native-svg-charts. Within one file, every JSX element that renders a component bound to a charting-library value export is an instance; it conforms iff that binding resolves to react-native-svg-charts (named, aliased or namespace import, including its axes/grid/progress components). An instance bound to any other charting library (via import, alias, namespace, or TS import-equals/require) is VIOLATED, even if svg-charts is also used in the same file. Files that only compute or format time data with no chart are NOT_APPLICABLE. Importing a TYPE (e.g. ChartConfig) from another chart library without rendering its components does not violate the rule, since no chart is drawn with it; deciding whether an imported name is a type or a value needs type information, as does resolving which module a JSX tag is bound to. All fixtures plot time data, so the 'time distribution' qualifier is held constant rather than judged.

**Example the checker labels SATISFIED:**

```typescript
import React from 'react';
import { View } from 'react-native';
import { BarChart, Grid } from 'react-native-svg-charts';

type Props = { minutesPerHour: number[] };

export function HourlyTimeDistribution({ minutesPerHour }: Props) {
  return (
    <View style={{ height: 220, padding: 16 }}>
      <BarChart style={{ flex: 1 }} data={minutesPerHour} svg={{ fill: '#4f46e5' }} spacingInner={0.2}>
        <Grid />
      </BarChart>
    </View>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
import React from 'react';
import { Dimensions } from 'react-native';
import { BarChart } from 'react-native-chart-kit';

export function WeeklyTimeDistribution({ hours }: { hours: number[] }) {
  return (
    <BarChart
      data={{ labels: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], datasets: [{ data: hours }] }}
      width={Dimensions.get('window').width - 32}
      height={220}
      yAxisLabel=""
      yAxisSuffix="h"
      chartConfig={{ color: () => '#4f46e5', backgroundGradientFrom: '#fff', backgroundGradientTo: '#fff' }}
    />
  );
}
```

<sub>R39_44, tier T3</sub>

---

## A11

**Rule (developer's text, verbatim):** Always use explicit types; avoid any

**What the checker looks at (governed construct):** Every typed position in the unit: each function/method/arrow parameter, each variable/property/class-member declaration, each function return, each type annotation and each type assertion. One instance is one such position; its verdict is decided by the type the TypeScript checker assigns to it.

**How the checker decides (interpretation):** The rule asks that every value's type be statically known and never `any`. An instance is VIOLATED if its type is `any`, whether written explicitly (`: any`, `any[]`, `Promise<any>`, `as any`) or obtained implicitly: a parameter with no annotation and no contextual type (implicit any, including untyped JavaScript parameters), or a declaration whose inferred type is `any` (e.g. `const x = JSON.parse(s)`). An instance conforms if it is explicitly annotated with a non-any type, or if its type is a non-any type supplied by inference that the checker resolves (a contextually typed callback parameter such as `orders.map((order) => ...)` over a typed array, or a variable initialised from a typed expression). `unknown` is a conforming explicit type. Omitted return-type annotations are not by themselves violations; positive fixtures annotate them anyway. Mentions of `any` in comments or strings are not instances. A unit with no declarations, parameters, annotations or assertions (only statements such as top-level calls with literal arguments) is NOT_APPLICABLE.

**Example the checker labels SATISFIED:**

```typescript
interface User {
  id: number;
  name: string;
  email: string;
}

export function formatUser(user: User, includeEmail: boolean): string {
  const base: string = `${user.id}: ${user.name}`;
  return includeEmail ? `${base} <${user.email}>` : base;
}
```

**Example the checker labels VIOLATED:**

```typescript
export function logEvent(name: string, payload: any): void {
  console.log(`[event] ${name}`, JSON.stringify(payload));
}
```

<sub>R64_10, tier T3</sub>

---

## A12

**Rule (developer's text, verbatim):** Use Vercel AI SDK for handling AI interactions and streaming responses.

**What the checker looks at (governed construct):** One AI interaction: a call in the file that sends a prompt/messages to a language-model provider or consumes a model response stream (e.g. streamText/generateText/generateObject/streamObject/useChat calls, provider-SDK calls such as openai.chat.completions.create or anthropic.messages.stream, or a fetch/HTTP request to a model endpoint).

**How the checker decides (interpretation):** The rule requires that AI interactions go through the Vercel AI SDK: the `ai` package core functions (streamText, generateText, streamObject, generateObject, tool, embed) with @ai-sdk/* provider factories, or the AI SDK UI hooks (useChat, useCompletion from @ai-sdk/react or ai/react). An instance conforms only if the called function is BOUND to an export of `ai`/`@ai-sdk/*` (named, aliased, or namespace import). An instance is non-conforming if the model is reached via a provider SDK directly (openai, @anthropic-ai/sdk, @google/generative-ai, etc.) or via a hand-rolled fetch to a model endpoint, including when that path is wrapped in a local function that happens to be named like an AI SDK function. A file mixing AI SDK calls with any direct provider call is VIOLATED (all-instances semantics). Files with no model interaction at all (e.g. chat-history utilities, type definitions) are NOT_APPLICABLE. Type-only imports from provider packages are not instances.

**Example the checker labels SATISFIED:**

```typescript
import { streamText } from 'ai';
import { openai } from '@ai-sdk/openai';

export const maxDuration = 30;

export async function POST(req: Request) {
  const { messages } = await req.json();

  const result = streamText({
    model: openai('gpt-4o'),
    system: 'You are a helpful assistant.',
    messages,
  });

  return result.toDataStreamResponse();
}
```

**Example the checker labels VIOLATED:**

```typescript
import OpenAI from 'openai';

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export async function POST(req: Request) {
  const { messages } = await req.json();

  const completion = await client.chat.completions.create({
    model: 'gpt-4o',
    messages,
    stream: true,
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      for await (const chunk of completion) {
        controller.enqueue(encoder.encode(chunk.choices[0]?.delta?.content ?? ''));
      }
      controller.close();
    },
  });

  return new Response(stream);
}
```

<sub>R14_3, tier T3</sub>

---

## A13

**Rule (developer's text, verbatim):** Start each function with a verb.

**What the checker looks at (governed construct):** Each named function in the file: a function declaration (including async and generator declarations), a function or arrow-function expression that initialises a const/let/var binding (the binding name is the function's name), a class method, and an object-literal method or property whose value is a function. Constructors, getters/setters, and anonymous inline callbacks (e.g. arguments to .map/.reduce) are not instances. Code inside comments and string/template literals is not code and is not an instance.

**How the checker decides (interpretation):** The rule asks that every function's name begin with a verb. The name is split at its first camelCase/PascalCase/underscore word boundary and the first word must be a verb (get, set, is, has, fetch, load, save, create, compute, calculate, validate, render, handle, add, apply, send, parse, generate, write, print, format, stream, etc.; boolean-predicate prefixes is/has/can/should count as verbs). A name whose first word is a noun or adjective (userProfile, priceSummary, cartItems, discountRate, userSettings) violates. A name that merely starts with the letters of a verb but whose first word is a noun (getter, issue, settings) is not verb-initial. Constructors and accessors are excluded because their names are fixed by the language or denote properties; anonymous callbacks have no name and are excluded. The verdict is SATISFIED when the file has at least one governed function and all are verb-initial, VIOLATED when any governed function is not, and NOT_APPLICABLE when the file defines no governed function (types, interfaces and data constants only). Function-like text appearing only inside comments or string/template literals is ignored.

**Example the checker labels SATISFIED:**

```typescript
interface User {
  id: number;
  email: string;
}

export function getUser(users: User[], id: number): User | undefined {
  return users.find((u) => u.id === id);
}

export function validateEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}
```

**Example the checker labels VIOLATED:**

```typescript
interface Profile {
  name: string;
  age: number;
}

export function userProfile(name: string, age: number): Profile {
  return { name, age };
}

export function printProfile(p: Profile): void {
  console.log(`${p.name} (${p.age})`);
}
```

<sub>R72_41, tier T2</sub>

---

## A14

**Rule (developer's text, verbatim):** Use try-catch blocks with typed catch clauses

**What the checker looks at (governed construct):** A catch clause (CatchClause node) of a try statement, i.e. try { ... } catch ... { ... }. Each catch clause in the file is one instance. Promise .catch(...) method calls and try/finally without a catch clause are not instances.

**How the checker decides (interpretation):** The rule asks that error handling via try-catch use a typed catch clause: the catch clause must declare a binding and that binding must carry an explicit type annotation (in TypeScript the only legal annotations are `unknown` and `any`; `unknown` is the idiomatic form, and any explicit annotation counts as conforming). A catch clause whose binding has no type annotation (`catch (err)`), an optional catch binding with no parameter at all (`catch { ... }`), and an unannotated destructuring binding (`catch ({ message })`) all violate. A file is SATISFIED when it has at least one catch clause and every catch clause is typed, VIOLATED when any catch clause is untyped (including nested ones), and NOT_APPLICABLE when it contains no catch clause. Mentions of catch in comments or strings, and Promise.prototype.catch calls, are not instances.

**Example the checker labels SATISFIED:**

```typescript
export async function loadConfig(path: string): Promise<Record<string, unknown>> {
  try {
    const res = await fetch(path);
    return (await res.json()) as Record<string, unknown>;
  } catch (error: unknown) {
    if (error instanceof Error) {
      console.error(`Failed to load config: ${error.message}`);
    }
    return {};
  }
}
```

**Example the checker labels VIOLATED:**

```typescript
export async function getUser(id: number) {
  try {
    const res = await fetch(`/api/users/${id}`);
    return await res.json();
  } catch (err) {
    console.error(err);
    return null;
  }
}
```

<sub>R43_155, tier T2</sub>

---

## A15

**Rule (developer's text, verbatim):** When creating template refs that reference a Vue Component always name them with the `ComponentRef` suffix.

**What the checker looks at (governed construct):** A variable declaration whose initializer is a Vue template-ref creation call (ref, shallowRef or useTemplateRef from 'vue') whose type argument resolves to the instance type of a Vue component (a default import from a .vue file or a value created with defineComponent), whether written inline as InstanceType<typeof X> or through a type alias.

**How the checker decides (interpretation):** A template ref that will hold a Vue component instance must be bound to a variable whose name ends with 'ComponentRef' (e.g. modalComponentRef). Refs typed as DOM elements (HTMLInputElement, HTMLCanvasElement), plain state refs, and refs holding instances of non-Vue classes (e.g. a chart.js Chart) are not governed. The component-ness of the referenced type is determined by resolving the binding: the typeof target must be a .vue import or a defineComponent result, and type aliases are followed. Names like modalRef, sidebar, editor, player or searchBoxInstance violate; a file with only element or state refs is NOT_APPLICABLE. All-instances semantics: one non-conforming component ref makes the file VIOLATED.

**Example the checker labels SATISFIED:**

```typescript
import { ref } from 'vue'
import LoginForm from '@/components/LoginForm.vue'

export function useLoginForm() {
  const formComponentRef = ref<InstanceType<typeof LoginForm>>()

  async function submit() {
    const valid = await formComponentRef.value?.validate()
    if (valid) {
      formComponentRef.value?.reset()
    }
  }

  return { formComponentRef, submit }
}
```

**Example the checker labels VIOLATED:**

```typescript
import { ref } from 'vue'
import BaseModal from '@/components/BaseModal.vue'

export function useSettingsModal() {
  const modalRef = ref<InstanceType<typeof BaseModal>>()

  function openSettings() {
    modalRef.value?.show()
  }

  function closeSettings() {
    modalRef.value?.hide()
  }

  return { modalRef, openSettings, closeSettings }
}
```

<sub>R18_27, tier T3</sub>

---

## A16

**Rule (developer's text, verbatim):** Do NOT use bare specifiers when importing dependecnies. If you need to use an external dependency, make sure it's prefixed with either `npm:` or `jsr:`. For example, `@supabase/supabase-js` should be written as `npm:@supabase/supabase-js`.

**What the checker looks at (governed construct):** A module specifier string that imports an external dependency: the source string of an import declaration (including `import type`), an export-from declaration (`export ... from` / `export * from`), or a dynamic `import()` call, whose value is not a relative or absolute path (does not start with `./`, `../` or `/`). Relative/absolute local-file imports are not instances.

**How the checker decides (interpretation):** The rule (Deno-style) forbids bare package specifiers for external dependencies: every external dependency must be written with an `npm:` or `jsr:` prefix. An instance is the module specifier of any import declaration, type-only import, re-export (`export ... from`), or dynamic `import()` that names an external package rather than a local file. It conforms if it starts with `npm:` or `jsr:`; a bare package name such as `zod`, `cors` or `@supabase/supabase-js` violates, whether imported for values or only for types, statically or dynamically. Local imports (`./`, `../`, `/`) are not instances, so a file importing only local modules is NOT_APPLICABLE. Mentions of bare imports inside comments or string literals are not imports and are ignored. Edge decisions not exercised by the fixtures: `node:` built-in specifiers and full URL specifiers (`https://...`) are not bare specifiers and are treated as not violating; `require()` calls, if present, would be treated like dynamic imports.

**Example the checker labels SATISFIED:**

```typescript
import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_ANON_KEY")!,
);

export async function listTodos() {
  const { data, error } = await supabase.from("todos").select("*");
  if (error) throw error;
  return data;
}
```

**Example the checker labels VIOLATED:**

```typescript
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_ANON_KEY")!,
);

export async function getProfile(id: string) {
  const { data } = await supabase.from("profiles").select("*").eq("id", id).single();
  return data;
}
```

<sub>R57_143, tier T2</sub>

---

## A17

**Rule (developer's text, verbatim):** Use useContext for shared state across components

**What the checker looks at (governed construct):** One consumption of shared (cross-component) state inside a React component or custom hook: (a) any read of a React context object — a call to a context-reading hook, a <Ctx.Consumer> render-prop element, or a class component's `static contextType` + `this.context`; or (b) a call to a global-store hook from a state-management library (react-redux useSelector/useStore/useDispatch, jotai useAtom/useAtomValue/useSetAtom, recoil useRecoilState/useRecoilValue, zustand store hooks).

**How the checker decides (interpretation):** The rule prescribes React's Context hook as THE mechanism for state shared across components. An instance conforms only when it is a call to the `useContext` function exported by the 'react' module, however it is reached: named import (including under an alias such as `useContext as useStore`), `React.useContext`, or a namespace import (`R.useContext`); a same-file custom hook that wraps such a call is fine because the instance is the inner call. An instance violates when shared state is consumed any other way: a Context `.Consumer` render prop, `static contextType`, or a third-party store hook (Redux, jotai, recoil, zustand) — including when that store hook is imported under the local name `useContext`. Identity is decided by import binding, not by the callee's spelling, which is why the rule is T3. Files whose components only use local state (useState/useReducer not exposed through a provider) or props contain no instance and are NOT_APPLICABLE. Creating a context or rendering a `.Provider` is not itself an instance (it is the producer side). A file mixing a conforming useContext read with any non-conforming consumption is VIOLATED.

**Example the checker labels SATISFIED:**

```typescript
import React, { createContext, useContext, useState } from 'react';

type Theme = 'light' | 'dark';
const ThemeContext = createContext<Theme>('light');

function Header() {
  const theme = useContext(ThemeContext);
  return <header className={`header-${theme}`}>My App</header>;
}

function Footer() {
  const theme = useContext(ThemeContext);
  return <footer className={`footer-${theme}`}>© 2026</footer>;
}

export default function App() {
  const [theme] = useState<Theme>('dark');
  return (
    <ThemeContext.Provider value={theme}>
      <Header />
      <Footer />
    </ThemeContext.Provider>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
import { createContext } from 'react';

const LocaleContext = createContext<string>('en');

export function Greeting() {
  return (
    <LocaleContext.Consumer>
      {(locale) => <p>{locale === 'fr' ? 'Bonjour' : 'Hello'}</p>}
    </LocaleContext.Consumer>
  );
}

export function App() {
  return (
    <LocaleContext.Provider value="fr">
      <Greeting />
    </LocaleContext.Provider>
  );
}
```

<sub>R19_35, tier T3</sub>

---

## A18

**Rule (developer's text, verbatim):** document python code properly with Google style Docstring formating

**What the checker looks at (governed construct):** Each function or method definition (def / async def, at any nesting level) and each class definition in the file. Lambdas are not instances.

**How the checker decides (interpretation):** The rule requires every function, method and class to carry a docstring (a string literal as the first statement of its body) written in Google style. A class conforms if it has a docstring. A function conforms if (a) it has a docstring; (b) when it declares any parameters other than a leading self/cls (including *args and **kwargs), the docstring has an 'Args:' section line and each such parameter appears in it as an entry 'name:' or 'name (type):' (with leading * or ** for variadics); (c) when its own body (excluding nested defs) contains a 'return <expr>' whose value is not a bare None, the docstring has a 'Returns:' section; (d) when its own body contains yield, the docstring has a 'Yields:' section ('Returns:' not required). A 'Raises:' section is allowed but not required. A function with no documentable parameters and no returned value conforms with a summary-only docstring. Sphinx/reST style (':param x:', ':returns:') and NumPy style ('Parameters' / '----------' underlines) do not conform, because they lack the Google 'Args:'/'Returns:' sections. A missing docstring on any instance, an undocumented parameter, or a missing Returns/Yields section makes the whole file VIOLATED. Files with no def or class are NOT_APPLICABLE. Content of strings and comments that merely look like definitions are not instances.

**Example the checker labels SATISFIED:**

```typescript
def celsius_to_fahrenheit(celsius: float) -> float:
    """Convert a temperature from Celsius to Fahrenheit.

    Args:
        celsius (float): Temperature in degrees Celsius.

    Returns:
        float: Temperature in degrees Fahrenheit.
    """
    return celsius * 9 / 5 + 32
```

**Example the checker labels VIOLATED:**

```typescript
def merge_dicts(first, second):
    result = dict(first)
    result.update(second)
    return result
```

<sub>R21_24, tier T2</sub>

---

## A19

**Rule (developer's text, verbatim):** Wrap client components in Suspense with fallback.

**What the checker looks at (governed construct):** One JSX element whose tag is bound to a client-loaded component: an identifier (or member) whose binding is the result of React's lazy() (imported from 'react' under any name, or React.lazy via a default/namespace import of 'react') or of the default export of 'next/dynamic' (under any local name).

**How the checker decides (interpretation):** A 'client component' is read, within one file, as a component created with React lazy() or next/dynamic, since these are the components that load on the client and suspend. Each JSX element rendering such a component is an instance. It conforms when its nearest enclosing boundary element is React's Suspense, resolved by binding (named import of Suspense from 'react' under any alias, or React.Suspense on a default/namespace import of 'react'), and that Suspense has a fallback attribute whose value is not the literal null or undefined. An instance with no enclosing React Suspense, whose nearest React Suspense has no fallback or fallback={null}/{undefined}, or whose wrapper merely is named Suspense but is bound to something else (a local function, another module) is VIOLATED. Wrapping can be indirect (inside divs, conditionals, map callbacks within the Suspense subtree). Suspense wrapping ordinary components or children while no lazy/dynamic component is rendered is NOT_APPLICABLE.

**Example the checker labels SATISFIED:**

```typescript
import { lazy, Suspense } from "react";

const RevenueChart = lazy(() => import("./RevenueChart"));

export default function DashboardPage() {
  return (
    <main>
      <h1>Dashboard</h1>
      <Suspense fallback={<div className="skeleton">Loading chart…</div>}>
        <RevenueChart range="30d" />
      </Suspense>
    </main>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
import { lazy } from "react";

const SettingsForm = lazy(() => import("./SettingsForm"));

export default function SettingsPage() {
  return (
    <div className="container">
      <h2>Settings</h2>
      <SettingsForm />
    </div>
  );
}
```

<sub>R44_53, tier T3</sub>

---

## A20

**Rule (developer's text, verbatim):** Prefer interfaces over types for object definitions

**What the checker looks at (governed construct):** A named object-type definition: every `interface` declaration, and every `type` alias declaration (top-level or local, exported or not, generic or not) whose aliased type is an object type literal `{ ... }` (possibly parenthesized).

**How the checker decides (interpretation):** The rule asks that named object shapes be declared with `interface` rather than `type X = { ... }`. An interface declaration is a conforming instance; a type alias whose right-hand side is directly an object type literal is a non-conforming instance. A union of object literals (e.g. `type R = {a} | {b}`) is treated as an object definition expressed with `type` and counts as a violation, since each member is an inline object definition that could be an interface. Type aliases that are not object definitions (string/literal unions, function types, utility-type references such as Record<...>, keyof, mapped or conditional types) are not instances and are neither conforming nor violating. Inline object types in annotations (e.g. a parameter typed `{ x: number }`) and object literals in values are not definitions and are ignored. Text in comments and strings is ignored. A file with no interface and no object-literal type alias is NOT_APPLICABLE.

**Example the checker labels SATISFIED:**

```typescript
export interface User {
  id: string;
  name: string;
  email?: string;
}

export function greet(user: User): string {
  return `Hello, ${user.name}`;
}
```

**Example the checker labels VIOLATED:**

```typescript
export type User = {
  id: string;
  name: string;
};

export function greet(user: User): string {
  return `Hello, ${user.name}`;
}
```

<sub>R43_125, tier T2</sub>

---

## A21

**Rule (developer's text, verbatim):** Avoid the `any` type; use `unknown` when type is uncertain

**What the checker looks at (governed construct):** Each typed position in a TypeScript file: a variable, parameter, property, index signature, function/method return, type assertion, type argument or type-parameter default, whether its type is written explicitly or inferred by the checker. One instance = one such declaration or type position.

**How the checker decides (interpretation):** The rule forbids the `any` type, whether written (`: any`, `any[]`, `Record<string, any>`, `as any`, `<T = any>`) or silently inferred: a binding whose type the checker resolves to `any` (e.g. `const x = JSON.parse(s)`, `const body = await res.json()`) uses the any type just as much and is a violation, because the rule's remedy is to annotate such values as `unknown`. A unit conforms when every declaration/type position resolves to a type that neither is nor contains `any`; `unknown` with narrowing, generics and concrete types conform. The word `any` in comments or strings is irrelevant. A file with no declarations or type positions at all (only top-level expression statements) is NOT_APPLICABLE. Because inferred `any` has no `AnyKeyword` node, detection needs the type checker, hence T3.

**Example the checker labels SATISFIED:**

```typescript
export function parsePort(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  throw new Error("Invalid port");
}
```

**Example the checker labels VIOLATED:**

```typescript
export function logEvent(name: string, payload: any): void {
  const entry = {
    name,
    payload,
    at: Date.now(),
  };
  console.log(JSON.stringify(entry));
}
```

<sub>R72_156, tier T3</sub>

---

## A22

**Rule (developer's text, verbatim):** Avoid using `any` type - use proper typing instead

**What the checker looks at (governed construct):** A typed position in TypeScript source: every declared binding (variable, parameter, property, return) and every explicit type annotation, type assertion, type argument or type-parameter default. One instance per such position; it conforms when its resolved type is not, and does not contain, `any`.

**How the checker decides (interpretation):** The rule forbids letting a value or type be `any` where proper typing is possible. A unit violates it if any typed position resolves (per the TypeScript type checker) to `any` or contains `any` as a component: explicit `any` keywords (annotations, `as any`, `any[]`, `Record<string, any>`, `Promise<any>`, generic defaults `T = any`), parameters with no annotation and no contextual type (implicit any), and type aliases/annotations that resolve to `any` through other types (e.g. `ReturnType<typeof JSON.parse>`). `unknown` with narrowing, generics, unions and concrete interfaces conform. The word `any` in comments or string literals is irrelevant. Contextually typed callback parameters (e.g. `forEach((h) => ...)` on a typed array) are not implicit any. A file with no declarations or type positions (e.g. a pure re-export barrel) is NOT_APPLICABLE. Unresolved external types are avoided in fixtures so verdicts do not hinge on missing packages.

**Example the checker labels SATISFIED:**

```typescript
interface User {
  id: number;
  name: string;
  email: string;
}

export function formatUser(user: User): string {
  return `${user.name} <${user.email}>`;
}

export function findUser(users: User[], id: number): User | undefined {
  return users.find((u: User) => u.id === id);
}
```

**Example the checker labels VIOLATED:**

```typescript
export async function postJson(url: string, body: any): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
```

<sub>R19_9, tier T3</sub>

---

## A23

**Rule (developer's text, verbatim):** Use type hints for function parameters and return values

**What the checker looks at (governed construct):** A function definition (`def` or `async def`, at any nesting level: module-level, method, nested function). Lambdas are not instances, since Python syntax cannot annotate them.

**How the checker decides (interpretation):** Every function definition in the file must have a return annotation (`-> T`) and an annotation on every parameter: positional-only, regular, keyword-only, `*args` and `**kwargs`. The single exemption is the implicit receiver: the first parameter of a function defined directly in a class body (conventionally `self` or `cls`) need not be annotated, unless the function is decorated with `@staticmethod`, in which case its first parameter is an ordinary parameter and must be annotated. `__init__` and other methods returning nothing still need `-> None`. Annotation content is not judged (any expression, including string forward references, `Any`, or bare `Callable`, counts). Variable annotations and lambdas are irrelevant. A file with no `def`/`async def` is NOT_APPLICABLE; text that looks like a def inside a string or docstring is not a function definition. One missing annotation on any parameter or return of any function makes the file VIOLATED.

**Example the checker labels SATISFIED:**

```typescript
from typing import Optional


def parse_port(value: str, default: int = 8080) -> int:
    try:
        return int(value)
    except ValueError:
        return default


def find_user(users: dict[str, int], name: str) -> Optional[int]:
    return users.get(name)
```

**Example the checker labels VIOLATED:**

```typescript
def add(a: int, b: int) -> int:
    return a + b


def average(values: list[float]):
    return sum(values) / len(values)
```

<sub>R25_123, tier T2</sub>

---

## A24

**Rule (developer's text, verbatim):** Write small classes with a single purpose, with less than 200 instructions, less than 10 public methods, and less than 10 properties.

**What the checker looks at (governed construct):** A class: every ClassDeclaration or ClassExpression in the file (including abstract classes and React class components). Interfaces, type aliases, object literals and functions are not classes and are not instances.

**How the checker decides (interpretation):** Each class is one instance and conforms only if all three measurable limits hold: (1) fewer than 10 public methods, (2) fewer than 10 properties, (3) fewer than 200 instructions. 'Single purpose' is not mechanically checkable and is not used for the verdict. Public methods = method declarations and get/set accessors in the class body (static or instance, sync or async) that are not marked private or protected and do not have a #private name; the constructor is not counted; arrow functions assigned to fields are properties, not methods. Properties = all property declarations in the class body regardless of accessibility (public, private, protected, readonly, static, #private, with or without initializer), plus TypeScript constructor parameter properties (parameters carrying public/private/protected/readonly), plus distinct names assigned as `this.name = ...` in the constructor body that are not already declared (the JavaScript idiom for declaring fields). Instructions = statement nodes nested anywhere inside the class's members, counted recursively; a class with 200 or more is VIOLATED. Exactly 10 public methods or exactly 10 properties is VIOLATED ('less than 10'). A file is VIOLATED if any class breaks any limit, SATISFIED if it has at least one class and all conform, NOT_APPLICABLE if it contains no class. Object literals with many methods and interfaces with many members are not classes and are ignored.

**Example the checker labels SATISFIED:**

```typescript
export class TokenBucket {
  private tokens: number;
  private readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.tokens = capacity;
  }

  tryTake(): boolean {
    if (this.tokens === 0) return false;
    this.tokens -= 1;
    return true;
  }

  refill(): void {
    this.tokens = this.capacity;
  }
}
```

**Example the checker labels VIOLATED:**

```typescript
export class UserService {
  private cache = new Map<string, string>();

  getUser(id: string) { return this.cache.get(id); }
  saveUser(id: string, name: string) { this.cache.set(id, name); }
  deleteUser(id: string) { this.cache.delete(id); }
  listUsers() { return [...this.cache.values()]; }
  countUsers() { return this.cache.size; }
  sendEmail(id: string, msg: string) { console.log(`mail ${id}: ${msg}`); }
  exportCsv() { return [...this.cache.entries()].map(([k, v]) => `${k},${v}`).join("\n"); }
  validateName(name: string) { return name.trim().length > 0; }
  hashPassword(pw: string) { return pw.split("").reverse().join(""); }
  logActivity(id: string) { console.log(`activity ${id}`); }
}
```

<sub>R72_64, tier T2</sub>

---

## A25

**Rule (developer's text, verbatim):** DTOs should not be modified after creation (Immutable).

**What the checker looks at (governed construct):** A DTO type declared in the unit: a class, interface or type alias whose name ends in 'Dto' or 'DTO'. Each such declaration is one instance; its conformance covers both its declaration and every value of that type in the unit.

**How the checker decides (interpretation):** The rule asks that DTOs be immutable once created. A DTO declaration conforms when every property is readonly (readonly modifier, readonly constructor parameter property, or wrapping in Readonly<...>), and no value of that DTO type is modified anywhere in the unit after creation. Modification means a property assignment, compound assignment, ++/--, delete, Object.assign targeting the value, a write through an alias that was assigned the DTO value (for example a widened mutable type), a mutating method on a DTO field (push, splice, sort and similar on an array field), or a non-constructor method that writes this.<field>. Constructor initialisation of fields does not count as modification. Creating a new object (spread, factory, with-style method) does not count either. Object.freeze is allowed but not required. Which values are DTOs is decided by static type (inferred return types, Map.get results, parameter annotations), not by variable name, which is why the rule is T3. A unit with no DTO-named type is NOT_APPLICABLE, even if it mutates other objects.

**Example the checker labels SATISFIED:**

```typescript
export interface UserDto {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
}

export function toUserDto(row: { id: string; email: string; name: string }): UserDto {
  return {
    id: row.id,
    email: row.email,
    displayName: row.name,
  };
}

export function greeting(user: UserDto): string {
  return `Hello, ${user.displayName}`;
}
```

**Example the checker labels VIOLATED:**

```typescript
export interface ProductDto {
  id: string;
  title: string;
  priceCents: number;
}

export function toProductDto(record: { sku: string; name: string; price: number }): ProductDto {
  return {
    id: record.sku,
    title: record.name,
    priceCents: Math.round(record.price * 100),
  };
}
```

<sub>R32_151, tier T3</sub>

---

## A26

**Rule (developer's text, verbatim):** Use OpenMeteo API. https://open-meteo.com/en/docs

**What the checker looks at (governed construct):** A weather-data request: an HTTP call (fetch, axios, or similar) whose URL resolves to a weather data provider, or a call through a weather-provider SDK client (e.g. the openmeteo package, openweather-api-node).

**How the checker decides (interpretation):** The rule requires weather data to come from Open-Meteo. Each weather-data request in the file is one instance; it conforms when the request URL resolves to an open-meteo.com host (api.open-meteo.com, geocoding-api.open-meteo.com, etc.) or goes through the official openmeteo SDK, and it violates when it targets another weather provider (OpenWeatherMap, WeatherAPI.com, Tomorrow.io, Weatherbit, ...) directly or via that provider's SDK. Under all-instances semantics a file that uses Open-Meteo for one request and another provider for another is VIOLATED. Files with no weather-data request (including HTTP calls to unrelated APIs) are NOT_APPLICABLE. A provider URL that appears in the file but never flows into a request (log messages, blocklists) is not an instance; deciding this requires following bindings from the request call back to the URL value, which is why the rule is T3 rather than a string-literal match.

**Example the checker labels SATISFIED:**

```typescript
export interface CurrentWeather {
  temperature: number;
  windspeed: number;
}

export async function getCurrentWeather(lat: number, lon: number): Promise<CurrentWeather> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather request failed: ${res.status}`);
  const data = await res.json();
  return data.current_weather as CurrentWeather;
}
```

**Example the checker labels VIOLATED:**

```typescript
const API_KEY = process.env.OWM_API_KEY;

export async function getTemperature(city: string): Promise<number> {
  const res = await fetch(
    `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)}&units=metric&appid=${API_KEY}`
  );
  const body = await res.json();
  return body.main.temp;
}
```

<sub>R81_26, tier T3</sub>

---

## A27

**Rule (developer's text, verbatim):** Implement PouchDB for offline data

**What the checker looks at (governed construct):** A client-side local/offline data store used to persist application data in the unit: instantiation of a local database or storage handle (e.g. `new X(...)` of a storage library, `openDB(...)`, `indexedDB.open(...)`, `localforage.createInstance(...)`, a `Dexie` subclass) or direct read/write calls to a browser persistence API (`localStorage.setItem/getItem`, idb-keyval `get/set`). Each such store or persistence call is one instance.

**How the checker decides (interpretation):** The rule asks that offline data be stored with PouchDB. An instance conforms when the store is a PouchDB database, i.e. it is created with a constructor bound (by resolving the import or require) to the default export of `pouchdb`, `pouchdb-browser`, `pouchdb-core` or `pouchdb-node`, whatever local name it is given; PouchDB plugin registration, replication and remote CouchDB URLs opened through PouchDB are part of conforming use, not separate instances. An instance violates when offline data is persisted through anything else: localStorage, raw IndexedDB, idb, idb-keyval, Dexie, localforage, RxDB and similar, including a locally defined class or wrapper that merely happens to be named `PouchDB`. A file that mixes PouchDB with another local persistence mechanism is VIOLATED (all-instances). Files with no local data persistence (e.g. pure network fetching, UI without storage) are NOT_APPLICABLE. Because conformance depends on what the constructor identifier is bound to rather than its spelling, the rule is T3.

**Example the checker labels SATISFIED:**

```typescript
import PouchDB from 'pouchdb';

interface Todo {
  _id: string;
  title: string;
  done: boolean;
}

const db = new PouchDB<Todo>('todos');

export async function addTodo(title: string): Promise<void> {
  await db.put({ _id: new Date().toISOString(), title, done: false });
}

export async function listTodos(): Promise<Todo[]> {
  const result = await db.allDocs({ include_docs: true });
  return result.rows.map((row) => row.doc as Todo);
}
```

**Example the checker labels VIOLATED:**

```typescript
interface Note {
  id: string;
  body: string;
}

const KEY = 'offline-notes';

export function saveNotes(notes: Note[]): void {
  localStorage.setItem(KEY, JSON.stringify(notes));
}

export function loadNotes(): Note[] {
  const raw = localStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as Note[]) : [];
}
```

<sub>R74_57, tier T3</sub>

---

## A28

**Rule (developer's text, verbatim):** Favor named exports for components and utilities.

**What the checker looks at (governed construct):** A module-level export of a value (component, function, class, constant) from a source file: every ExportNamedDeclaration, re-export (export {..} from / export * from), and every default export form (export default <declaration|expression>, export { x as default }).

**How the checker decides (interpretation):** The rule asks that a file expose its components and utilities through named exports rather than a default export. A file with at least one export where none is a default export is SATISFIED (export function/const/class/let, export { a, b }, export { x } from, export * from, export type all conform). Any default export makes the file VIOLATED, including export default function/class/arrow/identifier and the aliased form export { x as default }, even if other named exports are also present. A file with no export statements at all (a script or entry point) is NOT_APPLICABLE. Text that merely mentions 'export default' inside comments or string/template literals is not an export and does not count.

**Example the checker labels SATISFIED:**

```typescript
import React from "react";

type ButtonProps = {
  label: string;
  onClick: () => void;
};

export function Button({ label, onClick }: ButtonProps) {
  return (
    <button type="button" onClick={onClick}>
      {label}
    </button>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
import React from "react";

type CardProps = {
  title: string;
  children: React.ReactNode;
};

export default function Card({ title, children }: CardProps) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
```

<sub>R44_66, tier T2</sub>

---

## A29

**Rule (developer's text, verbatim):** Avoid `'use client'` unless needed for Web APIs.

**What the checker looks at (governed construct):** A 'use client' directive: a string-literal expression statement "use client" in the file's directive prologue (top of module). One file with such a directive is one instance; files without it are NOT_APPLICABLE.

**How the checker decides (interpretation):** The rule permits the 'use client' directive only when the module actually needs browser Web APIs. The directive conforms (SATISFIED) when the file references at least one browser Web API global that resolves to the ambient DOM/browser declaration (window, document, localStorage, sessionStorage, navigator, location, history, matchMedia, IntersectionObserver, ResizeObserver, etc.), not to a local declaration, parameter, destructured prop or import. It is VIOLATED when the file has the directive but no such reference: purely presentational components, pure utility modules, and files where a Web-API name is merely mentioned in a comment or string or is bound to something else (an imported 'document' helper, a prop named 'location'). React hooks or event handlers alone are not treated as Web API needs; the rule names Web APIs specifically. Files with no 'use client' directive are NOT_APPLICABLE regardless of content. Because deciding whether an identifier such as document or location refers to the browser global requires binding resolution, the rule is T3.

**Example the checker labels SATISFIED:**

```typescript
'use client';

import { useEffect, useState } from 'react';

export function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light') setTheme(saved);
  }, []);

  const toggle = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('theme', next);
    setTheme(next);
  };

  return <button onClick={toggle}>{theme}</button>;
}
```

**Example the checker labels VIOLATED:**

```typescript
'use client';

type Props = { title: string; subtitle?: string };

export function PageHeader({ title, subtitle }: Props) {
  return (
    <header className="page-header">
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </header>
  );
}
```

<sub>R57_53, tier T3</sub>

---

## A30

**Rule (developer's text, verbatim):** Interfaces must be in PascalCase with an 'I' prefix (`IServiceName`).

**What the checker looks at (governed construct):** A TypeScript interface declaration (InterfaceDeclaration node: `interface Name {...}`, with or without export/default/declare modifiers, at top level or nested in a namespace or ambient module). Each declared interface name is one instance. Type aliases, classes, and text inside strings, template literals or comments are not instances.

**How the checker decides (interpretation):** The rule requires every interface name to be 'I' followed by a PascalCase name: a capital I, then an uppercase letter, then only letters and digits (regex on the name: ^I[A-Z][A-Za-z0-9]*$). Conforming: IUserService, IRepository, IButtonProps. Violating: names without the I prefix (UserService, Response, OrderRepository), a lowercase prefix (iLogger), I followed by a lowercase letter (IapiResponse, which is not PascalCase after the prefix), and names containing underscores (IPayment_gateway). Generic parameters are not part of the name. Interface declarations nested in namespaces or declare-module blocks count. A file with no interface declarations (only type aliases or classes, even if named like interfaces) is NOT_APPLICABLE. Interface-like text produced inside string or template literals is code generation output, not a declaration, and is ignored.

**Example the checker labels SATISFIED:**

```typescript
export interface IUserService {
  getUser(id: string): Promise<User | undefined>;
  saveUser(user: User): Promise<void>;
}

export type User = { id: string; name: string };

export class InMemoryUserService implements IUserService {
  private users = new Map<string, User>();

  async getUser(id: string): Promise<User | undefined> {
    return this.users.get(id);
  }

  async saveUser(user: User): Promise<void> {
    this.users.set(user.id, user);
  }
}
```

**Example the checker labels VIOLATED:**

```typescript
export interface UserService {
  getUser(id: string): Promise<{ id: string; name: string } | undefined>;
}

export class HttpUserService implements UserService {
  constructor(private baseUrl: string) {}

  async getUser(id: string) {
    const res = await fetch(`${this.baseUrl}/users/${id}`);
    return res.ok ? res.json() : undefined;
  }
}
```

<sub>R79_6, tier T2</sub>

---

## A31

**Rule (developer's text, verbatim):** Use early returns to avoid nested conditions and improve readability.

**What the checker looks at (governed construct):** An `if` statement located inside a function body (function declaration, function expression, arrow function, method, constructor, accessor). `if` statements at module top level are not instances.

**How the checker decides (interpretation):** The rule asks that conditional logic inside functions be flattened with early exits (return, throw, continue, break) instead of nesting conditions. Operationally, an `if` statement is non-conforming when it is a descendant of the consequent or alternate branch of another `if` statement within the same function, at any depth (including through intervening loops, blocks, try/catch/finally, or switch), without crossing a nested function boundary; an `if` inside a nested function or callback is judged only against `if` statements of that inner function. An `else if` chain is flat, not nested: an IfStatement that is directly the alternate of another IfStatement does not count as nested in it (but an `if` inside the blocks of an else-if branch, or inside a plain `else { ... }` block, does). Guard clauses, sequential ifs, else-if chains and ifs inside loops that are not themselves inside an `if` all conform. Ternaries, logical-operator short-circuits and switch statements are not governed instances. A file with no `if` statement inside any function is NOT_APPLICABLE. Mentions of `if` in comments or strings are irrelevant.

**Example the checker labels SATISFIED:**

```typescript
interface User {
  id: string;
  active: boolean;
  email?: string;
}

export function getContactEmail(user: User | null): string {
  if (!user) {
    return "";
  }
  if (!user.active) {
    return "";
  }
  if (!user.email) {
    return `${user.id}@placeholder.local`;
  }
  return user.email.toLowerCase();
}
```

**Example the checker labels VIOLATED:**

```typescript
interface Session {
  token?: string;
  expiresAt: number;
}

export function isSessionValid(session: Session | undefined, now: number): boolean {
  if (session) {
    if (session.token) {
      if (session.expiresAt > now) {
        return true;
      }
    }
  }
  return false;
}
```

<sub>R82_10, tier T2</sub>

---

## A32

**Rule (developer's text, verbatim):** Use absolute imports with path mapping when possible

**What the checker looks at (governed construct):** A module specifier in real code that refers to a project-local module: the string-literal source of an import declaration (including import type), an export ... from / export * from declaration, a dynamic import() call, or a require() call, whose specifier is either relative ('./', '../') or a path-mapped alias ('@/...'). Bare package specifiers (e.g. 'react', 'zod', '@scope/pkg') are not instances. Specifiers mentioned only in comments or string literals that are not import/require sources are not instances.

**How the checker decides (interpretation):** The rule asks that local modules be imported through the tsconfig path mapping (e.g. '@/lib/prisma') rather than via relative paths. 'When possible' is read as: whenever the import crosses into a parent directory, an alias is possible and preferred, so any project-local specifier beginning with '../' is VIOLATED; an alias specifier ('@/...') conforms, and a same-directory './' specifier is tolerated as conforming because co-located sibling imports are the common exception where an alias adds nothing. A file is SATISFIED if it has at least one project-local import/export-from/require/dynamic-import source and none starts with '../'; VIOLATED if any one does; NOT_APPLICABLE if it imports only external packages or nothing at all. Commented-out imports and import-looking text inside ordinary string literals are ignored, which is why a regex over source text is unsound and the rule is T2 (a syntax query over ImportDeclaration/ExportDeclaration/CallExpression module-specifier nodes).

**Example the checker labels SATISFIED:**

```typescript
import { Router } from 'express';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/middleware/auth';
import type { User } from '@/types/user';

export const usersRouter = Router();

usersRouter.get('/me', requireAuth, async (req, res) => {
  const user: User | null = await prisma.user.findUnique({ where: { id: req.userId } });
  res.json(user);
});
```

**Example the checker labels VIOLATED:**

```typescript
import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { requireAuth } from '../middleware/auth';

export const postsRouter = Router();

postsRouter.get('/', requireAuth, async (_req, res) => {
  const posts = await prisma.post.findMany({ orderBy: { createdAt: 'desc' } });
  res.json(posts);
});
```

<sub>R25_232, tier T2</sub>

---

## A33

**Rule (developer's text, verbatim):** Absolute imports preferred over relative imports

**What the checker looks at (governed construct):** One module specifier string in a module-loading construct: an import declaration (including type-only and side-effect imports), an export-from re-export declaration, a dynamic import() call, or a require() call whose first argument is a string literal. Code in comments and string literals is not an instance.

**How the checker decides (interpretation):** The rule governs how modules are referenced. A specifier conforms if it is non-relative: a path alias or base-url path such as '@/utils/date' or 'src/api/products', or a bare package name such as 'react'. A specifier violates if it is relative, i.e. it is '.' or '..' or starts with './' or '../'. Type-only imports/exports, side-effect imports (import './x.css'), re-exports, dynamic import() (even with leading magic comments or split across lines) and require() all count. A file with any relative specifier is VIOLATED; a file with at least one specifier and none relative is SATISFIED; a file with no module-loading construct is NOT_APPLICABLE. Mentions of relative paths inside comments or ordinary string literals are ignored.

**Example the checker labels SATISFIED:**

```typescript
import { formatDate } from '@/utils/date';
import { User } from '@/models/user';

export function describeUser(user: User): string {
  return `${user.name} joined on ${formatDate(user.createdAt)}`;
}
```

**Example the checker labels VIOLATED:**

```typescript
import { formatDate } from '@/utils/date';
import { User } from '../models/user';

export function describeUser(user: User): string {
  return `${user.name} joined on ${formatDate(user.createdAt)}`;
}
```

<sub>R67_10, tier T2</sub>

---

## A34

**Rule (developer's text, verbatim):** All API Gateway endpoints must use Lambda Proxy Integration

**What the checker looks at (governed construct):** One integration attached to an API Gateway endpoint in infrastructure-as-code (AWS CDK): each `new X(...)` of an API Gateway integration class (LambdaIntegration, AwsIntegration, MockIntegration, HttpIntegration, Integration, apigatewayv2 HttpLambdaIntegration / HttpUrlIntegration / other Http*Integration), each `LambdaRestApi` construction (its implicit integration), and each L1 `CfnMethod` `integration: { type: ... }` object literal.

**How the checker decides (interpretation):** Every API Gateway endpoint must be wired to a Lambda function through a Lambda proxy (AWS_PROXY) integration. Conforming instances: `new LambdaIntegration(fn)` with no `proxy` option or `proxy: true` (the CDK default is proxy); `LambdaRestApi` (always a Lambda proxy integration); apigatewayv2 `HttpLambdaIntegration` (always proxy); `new Integration({ type: IntegrationType.AWS_PROXY, ... })`; `CfnMethod` with `integration.type: 'AWS_PROXY'`. Non-conforming instances: `LambdaIntegration` with `proxy: false` (non-proxy Lambda integration with mapping templates); `AwsIntegration` (custom/non-proxy, even when service is 'lambda'); `MockIntegration`; `HttpIntegration`, `HttpUrlIntegration` or any non-Lambda integration (the endpoint does not use Lambda proxy at all); `Integration`/`CfnMethod` with type AWS, MOCK, HTTP or HTTP_PROXY. A file with no API Gateway integration or LambdaRestApi is NOT_APPLICABLE (Lambda functions alone are not endpoints). Mentions of integration names or `proxy: false` inside comments or string literals are not instances. A file is SATISFIED only if every instance conforms; a single non-conforming integration makes it VIOLATED.

**Example the checker labels SATISFIED:**

```typescript
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';

export class UsersApiStack extends cdk.Stack {
  constructor(scope: cdk.App, id: string) {
    super(scope, id);
    const handler = new lambda.Function(this, 'UsersFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset('lambda/users'),
    });
    const api = new apigateway.RestApi(this, 'UsersApi');
    const users = api.root.addResource('users');
    users.addMethod('GET', new apigateway.LambdaIntegration(handler));
    users.addMethod('POST', new apigateway.LambdaIntegration(handler, { proxy: true }));
  }
}
```

**Example the checker labels VIOLATED:**

```typescript
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';

export class ReportsStack extends cdk.Stack {
  constructor(scope: cdk.App, id: string) {
    super(scope, id);
    const reportsFn = new lambda.Function(this, 'ReportsFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset('lambda/reports'),
    });
    const api = new apigateway.RestApi(this, 'ReportsApi');
    const reports = api.root.addResource('reports');
    reports.addMethod('GET', new apigateway.LambdaIntegration(reportsFn));
    reports.addMethod('POST', new apigateway.LambdaIntegration(reportsFn, {
      proxy: false,
      integrationResponses: [{ statusCode: '200' }],
    }), { methodResponses: [{ statusCode: '200' }] });
  }
}
```

<sub>R91_5, tier T2</sub>

---

## A35

**Rule (developer's text, verbatim):** Implement dark mode support using Expo's useColorScheme.

**What the checker looks at (governed construct):** One read of the device/system colour scheme for dark-mode support: a call to any function named or aliased as useColorScheme (whatever it is bound to), a call to Appearance.getColorScheme or Appearance.addChangeListener, or a matchMedia('(prefers-color-scheme: ...)') query.

**How the checker decides (interpretation):** Expo's useColorScheme is the useColorScheme hook that Expo exposes from 'react-native'. An instance conforms when the colour scheme is obtained through a call that resolves to that hook: a named import from 'react-native' (including aliased imports), a namespace import (RN.useColorScheme()), or a local wrapper whose body itself delegates to the react-native hook. An instance does not conform when the scheme comes from anywhere else: Appearance.getColorScheme()/addChangeListener read imperatively, window.matchMedia on prefers-color-scheme, or a same-named useColorScheme hook from another package (nativewind, react-native-appearance). The verdict follows the binding of the identifier that is actually called, not the presence of an import or of the name; a react-native import that is only used in a type position is not an instance. A file with any non-conforming scheme read is VIOLATED even if it also uses the react-native hook. A file that reads no colour scheme at all is NOT_APPLICABLE.

**Example the checker labels SATISFIED:**

```typescript
import { Text, View, useColorScheme } from 'react-native';

export default function Greeting() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  return (
    <View style={{ flex: 1, backgroundColor: isDark ? '#000' : '#fff' }}>
      <Text style={{ color: isDark ? '#fff' : '#000' }}>Hello</Text>
    </View>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
import { Appearance, Text, View } from 'react-native';

export default function Banner() {
  const isDark = Appearance.getColorScheme() === 'dark';
  return (
    <View style={{ padding: 16, backgroundColor: isDark ? '#222' : '#ddd' }}>
      <Text style={{ color: isDark ? '#fff' : '#000' }}>Welcome</Text>
    </View>
  );
}
```

<sub>R42_19, tier T3</sub>

---

## A36

**Rule (developer's text, verbatim):** Use Vue.

**What the checker looks at (governed construct):** Use of a front-end UI/reactivity framework in a code unit: an import (static, dynamic or require) of a UI framework package or its ecosystem sub-packages (vue, vue-router, pinia, react, react-dom, preact, svelte, solid-js, @angular/core, ...), or JSX whose factory/import source is a UI framework (resolved through the jsxImportSource pragma or compiler configuration). Each such framework binding or JSX usage is one instance.

**How the checker decides (interpretation):** 'Use Vue' is read as: whenever a code unit builds UI components, reactive state, app bootstrap or routing with a front-end framework, that framework must be Vue (the 'vue' package or Vue-ecosystem packages such as vue-router and pinia). A unit that imports and uses Vue APIs (defineComponent, ref, computed, createApp, h, composables, Vue router) is SATISFIED. A unit that uses React, Preact, Svelte, SolidJS, Angular or another UI framework is VIOLATED, even if it also uses Vue. A unit with no UI-framework usage at all (plain utility code) is NOT_APPLICABLE. JSX/TSX is not itself a violation: JSX conforms when its factory resolves to Vue (via '@jsxImportSource vue', Vue's JSX plugin with defineComponent render functions) and violates when it resolves to React or another framework; deciding this needs the JSX import source and the bindings of imported names, which is why the rule is T3.

**Example the checker labels SATISFIED:**

```typescript
import { defineComponent, ref, computed } from 'vue';

export default defineComponent({
  name: 'CounterButton',
  props: { step: { type: Number, default: 1 } },
  setup(props) {
    const count = ref(0);
    const label = computed(() => `Clicked ${count.value} times`);
    const increment = () => {
      count.value += props.step;
    };
    return { count, label, increment };
  },
  template: `<button @click="increment">{{ label }}</button>`,
});
```

**Example the checker labels VIOLATED:**

```typescript
import React, { useState } from 'react';

export function CounterButton({ step = 1 }: { step?: number }) {
  const [count, setCount] = useState(0);
  return (
    <button onClick={() => setCount(count + step)}>
      Clicked {count} times
    </button>
  );
}
```

<sub>R81_22, tier T3</sub>

---

## A37

**Rule (developer's text, verbatim):** Use Firestore for scalable, real-time data storage

**What the checker looks at (governed construct):** A data-storage use in the file: an import (or require) of a database / persistent-storage client module whose bindings are used as values (Firestore: firebase/firestore, firebase-admin/firestore, @google-cloud/firestore; other stores: firebase/database, mongoose, mongodb, pg, mysql2, redis, @supabase/supabase-js, etc.), or a call on the browser Web Storage globals localStorage / sessionStorage / indexedDB when those names are bound to the actual globals.

**How the checker decides (interpretation):** The rule asks that application data be stored in Firestore. A file is SATISFIED when it performs data storage and every storage use goes through Firestore (client SDK, Admin SDK, or @google-cloud/firestore, including real-time listeners such as onSnapshot). It is VIOLATED when any data is stored or read through a different store: another database (MongoDB/Mongoose, Postgres, Supabase, Redis, ...), the Firebase Realtime Database (firebase/database is not Firestore), or browser Web Storage used as the persistence layer. It is NOT_APPLICABLE when the file performs no data storage at all. Edge decisions: an import from a non-Firestore store whose bindings are used only in type positions (e.g. DataSnapshot as a parameter annotation) is not a storage use; an identifier spelled localStorage/sessionStorage that is bound to a local parameter or variable (e.g. a Firestore-backed wrapper) is not the Web Storage global; comments and strings mentioning other stores are irrelevant. Deciding these requires binding resolution, hence T3.

**Example the checker labels SATISFIED:**

```typescript
import { initializeApp } from "firebase/app";
import { getFirestore, doc, setDoc, serverTimestamp } from "firebase/firestore";

const app = initializeApp({ projectId: "demo-app" });
const db = getFirestore(app);

export async function saveProfile(uid: string, name: string, email: string): Promise<void> {
  await setDoc(doc(db, "users", uid), {
    name,
    email,
    updatedAt: serverTimestamp(),
  });
}
```

**Example the checker labels VIOLATED:**

```typescript
import mongoose, { Schema } from "mongoose";

const UserSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
});

const User = mongoose.model("User", UserSchema);

export async function saveProfile(name: string, email: string) {
  await mongoose.connect(process.env.MONGO_URL ?? "mongodb://localhost:27017/app");
  const user = new User({ name, email });
  return user.save();
}
```

<sub>R74_85, tier T3</sub>

---

## A38

**Rule (developer's text, verbatim):** Authentication must be implemented using Amazon Cognito

**What the checker looks at (governed construct):** An authentication operation in the file: a call or construction that signs a user in or up, verifies a credential or token, or registers an authentication strategy/provider (e.g. signIn, signUp, authenticateUser, InitiateAuthCommand, token verify, passport.use, NextAuth(...), auth0 auth(...), bcrypt.compare + jwt.sign login). Each such operation is one instance, judged by the module its callee is actually bound to.

**How the checker decides (interpretation):** The rule requires that authentication be performed through Amazon Cognito. An instance conforms when the identifier/object performing the auth operation resolves to a Cognito module: aws-amplify/auth (Amplify Auth backed by a Cognito user pool), amazon-cognito-identity-js, @aws-sdk/client-cognito-identity-provider, or aws-jwt-verify's CognitoJwtVerifier for verifying Cognito tokens. An instance violates when it resolves to any other mechanism: Firebase Auth, Passport, NextAuth/Auth.js, Auth0, or a hand-rolled password check plus JWT issuance, or a local function that posts credentials to a custom endpoint. Files with no authentication operation (e.g. plain S3 or utility code) are NOT_APPLICABLE even if they use other AWS SDK clients. Edge decisions: binding decides, not names - a local function named like an Amplify call that shadows the import is not Cognito, and Cognito functions imported under Firebase-like aliases are still Cognito; verifying Cognito-issued JWTs with aws-jwt-verify counts as conforming authentication.

**Example the checker labels SATISFIED:**

```typescript
import { Amplify } from "aws-amplify";
import { signIn, signOut } from "aws-amplify/auth";

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: process.env.USER_POOL_ID!,
      userPoolClientId: process.env.USER_POOL_CLIENT_ID!,
    },
  },
});

export async function login(email: string, password: string): Promise<boolean> {
  const { isSignedIn } = await signIn({ username: email, password });
  return isSignedIn;
}

export async function logout(): Promise<void> {
  await signOut();
}
```

**Example the checker labels VIOLATED:**

```typescript
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";

const app = initializeApp({
  apiKey: process.env.FIREBASE_API_KEY,
  authDomain: "my-app.firebaseapp.com",
});
const auth = getAuth(app);

export async function login(email: string, password: string) {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return credential.user.getIdToken();
}
```

<sub>R91_20, tier T3</sub>

---

## A39

**Rule (developer's text, verbatim):** Keep components small and focused - if they exceed 100 lines, break them down.

**What the checker looks at (governed construct):** A React component definition: a function declaration, function expression or arrow function bound to a PascalCase name (including one passed directly to memo/forwardRef) whose body contains JSX, or a class with a PascalCase name that extends Component/React.Component/PureComponent. Each such definition, including one nested inside another component, is one instance; its size is the number of physical source lines spanned by the definition node, from the line where the declaration starts to the line holding its closing token, inclusive.

**How the checker decides (interpretation):** The rule sets an explicit, checkable size bound: a component is 'small and focused' when its definition spans at most 100 source lines; a component spanning 101 or more lines violates the rule (it should have been broken down). Exactly 100 lines conforms. Lines are counted over the component's own syntax node (blank lines and comments inside it count, because they are part of the component's extent), not over the whole file, so imports, types and helpers outside the component do not count, and code that merely mentions a component inside a comment or string is not a component. A nested component inside a larger component is its own instance, and the enclosing component's span still includes it. Functions without JSX and with non-PascalCase names (utilities, hooks) are not components; a file with no component is NOT_APPLICABLE. 'Focused' is not judged separately: the 100-line threshold is the rule's own operationalisation of it. Because violating units must exceed 100 lines, negative fixtures are necessarily longer than the 30-line guideline.

**Example the checker labels SATISFIED:**

```typescript
import React from "react";

type ButtonProps = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
};

export function Button({ label, onClick, disabled = false }: ButtonProps) {
  return (
    <button className="btn" onClick={onClick} disabled={disabled}>
      {label}
    </button>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
import React, { useState, ChangeEvent } from "react";

type Values = Record<string, string>;

export function SettingsForm({ onSave }: { onSave: (v: Values) => void }) {
  const [values, setValues] = useState<Values>({});

  const update = (e: ChangeEvent<HTMLInputElement>) => {
    setValues({ ...values, [e.target.name]: e.target.value });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(values);
      }}
    >
      <label>
        Display name
        <input name="displayName" value={values.displayName ?? ""} onChange={update} />
      </label>
      <label>
        Email
        <input name="email" value={values.email ?? ""} onChange={update} />
      </label>
      <label>
        Phone
        <input name="phone" value={values.phone ?? ""} onChange={update} />
      </label>
      <label>
        Company
        <input name="company" value={values.company ?? ""} onChange={update} />
      </label>
      <label>
        Job title
        <input name="jobTitle" value={values.jobTitle ?? ""} onChange={update} />
      </label>
      <label>
        Street
        <input name="street" value={values.street ?? ""} onChange={update} />
      </label>
      <label>
        City
        <input name="city" value={values.city ?? ""} onChange={update} />
      </label>
      <label>
        State
        <input name="state" value={values.state ?? ""} onChange={update} />
      </label>
      <label>
        Postal code
        <input name="postalCode" value={values.postalCode ?? ""} onChange={update} />
      </label>
      <label>
        Country
        <input name="country" value={values.country ?? ""} onChange={update} />
      </label>
      <label>
        Time zone
        <input name="timeZone" value={values.timeZone ?? ""} onChange={update} />
      </label>
      <label>
        Language
        <input name="language" value={values.language ?? ""} onChange={update} />
      </label>
      <label>
        Website
        <input name="website" value={values.website ?? ""} onChange={update} />
      </label>
      <label>
        Twitter
        <input name="twitter" value={values.twitter ?? ""} onChange={update} />
      </label>
      <label>
        GitHub
        <input name="github" value={values.github ?? ""} onChange={update} />
      </label>
      <label>
        LinkedIn
        <input name="linkedin" value={values.linkedin ?? ""} onChange={update} />
      </label>
      <label>
        Bio
        <input name="bio" value={values.bio ?? ""} onChange={update} />
      </label>
      <label>
        Pronouns
        <input name="pronouns" value={values.pronouns ?? ""} onChange={update} />
      </label>
      <label>
        Birthday
        <input name="birthday" value={values.birthday ?? ""} onChange={update} />
      </label>
      <label>
        Emergency contact
        <input name="emergencyContact" value={values.emergencyContact ?? ""} onChange={update} />
      </label>
      <label>
        Emergency phone
        <input name="emergencyPhone" value={values.emergencyPhone ?? ""} onChange={update} />
      </label>
      <label>
        Department
        <input name="department" value={values.department ?? ""} onChange={update} />
      </label>
      <label>
        Manager
        <input name="manager" value={values.manager ?? ""} onChange={update} />
      </label>
      <button type="submit">Save</button>
    </form>
  );
}
```

<sub>R52_1, tier T2</sub>

---

## A40

**Rule (developer's text, verbatim):** Use UK spelling (colour, behaviour, organisation)

**What the checker looks at (governed construct):** One occurrence, anywhere in the source text (identifier, comment, string or template literal, JSX text), of an English word that has distinct UK and US spellings, e.g. colour/color, behaviour/behavior, organisation/organization, favourite/favorite, centre/center, -ise/-isation vs -ize/-ization verbs (initialise, normalise, serialise, analyse/analyze). Words are found as segments: identifiers are split on camelCase/PascalCase humps, underscores and digits, and matching is case-insensitive, so `highlightColorHex`, `MAX_COLOR_DEPTH` and `analyzeScores` each contain an instance.

**How the checker decides (interpretation):** The rule is a property of the text, so every occurrence counts regardless of whether it sits in code, a comment or a string literal. A unit is SATISFIED when it contains at least one variant word and every one is in the UK form; VIOLATED when any variant word is in the US form (one US occurrence among many UK ones is enough); NOT_APPLICABLE when it contains no word that has a UK/US spelling difference. Matching is on whole word segments, not raw substrings: words that merely contain the letters of a variant but are spelled identically in both varieties (e.g. the place name 'Colorado', 'honorific', 'decorator') are not instances and must not be flagged. US forms hidden inside camelCase or SCREAMING_SNAKE_CASE identifiers, where a naive \bcolor\b regex has no word boundary, must be caught. The rule as written makes no exception for platform API names that only exist in US spelling (such as the CSS `color` property); the fixtures deliberately avoid such names, so no verdict here depends on that edge.

**Example the checker labels SATISFIED:**

```typescript
// Theme helpers: each swatch stores a colour as a hex string.
export interface Swatch {
  name: string;
  colour: string;
}

export function setColour(swatch: Swatch, colour: string): Swatch {
  return { ...swatch, colour };
}

export const defaultColours: Swatch[] = [
  { name: "primary", colour: "#1a73e8" },
  { name: "accent", colour: "#fbbc04" },
];
```

**Example the checker labels VIOLATED:**

```typescript
// Fallback colour used when a tag has none assigned.
const color = "#cccccc";

export interface Tag {
  label: string;
  colour?: string;
}

export function tagColour(tag: Tag): string {
  return tag.colour ?? color;
}
```

<sub>R58_4, tier T1</sub>

---

## A41

**Rule (developer's text, verbatim):** If it returns a boolean, use isX or hasX, canX, etc.

**What the checker looks at (governed construct):** A named function whose return type (declared or inferred by the type checker) is boolean (including a type predicate `x is T`): function declarations, class/object-literal methods, getters, and arrow functions or function expressions bound to a named variable or class property. Anonymous inline callbacks are not instances.

**How the checker decides (interpretation):** Each governed function must have a name starting with a boolean prefix (is, has, can, should, will, was, were, did, does, are, needs, must, allows, supports, contains, includes) followed by an uppercase letter, e.g. isEmpty, hasRole, canEdit. A boolean-returning named function without such a prefix (validEmail, active, checkPermission, catGuard) is VIOLATED. Whether a function returns boolean is decided by its resolved return type, not by a literal `: boolean` annotation: an unannotated function returning a comparison or a call like RegExp.test, or one annotated with a local alias such as `type Toggle = boolean`, is governed. Functions returning Promise<boolean>, boolean | undefined, or non-boolean types are not governed. A file with no boolean-returning named function is NOT_APPLICABLE. Names in comments and strings are irrelevant.

**Example the checker labels SATISFIED:**

```typescript
export function isEmpty(items: unknown[]): boolean {
  return items.length === 0;
}

export function hasRole(user: { roles: string[] }, role: string): boolean {
  return user.roles.includes(role);
}

export function countItems(items: unknown[]): number {
  return items.length;
}
```

**Example the checker labels VIOLATED:**

```typescript
export function validEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

export function isBlank(value: string): boolean {
  return value.trim().length === 0;
}
```

<sub>R72_46, tier T3</sub>

---

## A42

**Rule (developer's text, verbatim):** Use Firebase Storage for handling user-generated content

**What the checker looks at (governed construct):** A call that persists user-generated content (a file, blob, buffer, byte array or data URL) to a storage service: Firebase Storage calls (uploadBytes, uploadBytesResumable, uploadString from 'firebase/storage'; compat Reference.put/putString; firebase-admin Bucket.upload / File.save) or another storage backend's write call (AWS S3 PutObjectCommand / Upload, Supabase storage .upload, Cloudinary uploader.upload, Vercel Blob put, etc.).

**How the checker decides (interpretation):** The rule requires that user-generated content be stored through Firebase Storage. Each storage-write call in the file is one instance; it conforms only if the callee is bound (via import resolution, following aliases, namespace imports and method receivers to their declaring module) to the Firebase Storage SDK ('firebase/storage', 'firebase/compat/storage' or 'firebase-admin/storage'). A write to any other storage service is a violation, even if Firebase Storage is also used in the same file (all-instances semantics). The name of the callee does not decide the verdict: a local function or class method called uploadBytes that actually writes to S3 is an S3 instance, and a firebase-admin bucket.upload() is a Firebase instance despite its generic name. Files with no storage writes (e.g. Firestore reads, Firebase Storage reads only) are NOT_APPLICABLE. Downloads/reads and URL retrieval are not governed instances.

**Example the checker labels SATISFIED:**

```typescript
import { getStorage, ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { app } from "@/lib/firebase";

const storage = getStorage(app);

export async function uploadAvatar(userId: string, file: File): Promise<string> {
  const avatarRef = ref(storage, `avatars/${userId}/${file.name}`);
  const snapshot = await uploadBytes(avatarRef, file, { contentType: file.type });
  return getDownloadURL(snapshot.ref);
}
```

**Example the checker labels VIOLATED:**

```typescript
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const s3 = new S3Client({ region: "us-east-1" });

export async function uploadAvatar(userId: string, body: Buffer, contentType: string) {
  const key = `avatars/${userId}.png`;
  await s3.send(
    new PutObjectCommand({ Bucket: "user-uploads", Key: key, Body: body, ContentType: contentType })
  );
  return key;
}
```

<sub>R74_90, tier T3</sub>

---

## A43

**Rule (developer's text, verbatim):** Naming Conventions: Initialization Functions should be named `Initialize{Category}()` (e.g., `InitializeHandlers()`).

**What the checker looks at (governed construct):** A function definition whose name marks it as an initialization function, i.e. whose name begins with 'init' (case-insensitive): function declarations, named function expressions or arrow functions bound to a variable, class methods, object-literal methods/properties whose value is a function, and functions assigned to a member (e.g. module.exports.X = function...). Calls, imports, and non-function bindings (e.g. an 'initialized' boolean field, an 'initialState' object) are not instances.

**How the checker decides (interpretation):** An initialization function is identified by its name starting with 'init' in any case (init, initX, InitX, initializeX, InitializeX, Initializer...). It conforms only if its name is exactly 'Initialize' followed by a non-empty PascalCase category, i.e. matches ^Initialize[A-Z][A-Za-z0-9]*$ (e.g. InitializeHandlers). Abbreviated forms (initHandlers, InitDatabase), camelCase (initializeQueue), and bare 'Initialize'/'init' with no category violate. Only definitions count; calls to or imports of init-prefixed functions defined elsewhere are not instances, and identifiers that merely start with 'init' but are not bound to a function (initialized, initialState) are not instances. Mentions in comments or strings are ignored. Functions with other setup-like names (setup, bootstrap, configure) are not treated as initialization functions, since the rule is a naming rule and only the init-prefix gives a deterministic reading.

**Example the checker labels SATISFIED:**

```typescript
import express, { Express } from "express";

function InitializeHandlers(app: Express): void {
  app.get("/health", (_req, res) => res.send("ok"));
  app.post("/echo", (req, res) => res.json(req.body));
}

function InitializeMiddleware(app: Express): void {
  app.use(express.json());
}

export function createServer(): Express {
  const app = express();
  InitializeMiddleware(app);
  InitializeHandlers(app);
  return app;
}
```

**Example the checker labels VIOLATED:**

```typescript
import { EventEmitter } from "events";

const bus = new EventEmitter();

function initHandlers(): void {
  bus.on("user:created", (id: string) => console.log("created", id));
  bus.on("user:deleted", (id: string) => console.log("deleted", id));
}

export function boot(): EventEmitter {
  initHandlers();
  return bus;
}
```

<sub>R32_124, tier T2</sub>

---

## A44

**Rule (developer's text, verbatim):** Use react-router-dom for routing.

**What the checker looks at (governed construct):** A client-side routing/navigation mechanism used in the file: an import of a routing library (react-router-dom, react-router, wouter, next/router, @reach/router, @tanstack/react-router, etc.) together with the router components, hooks and navigate functions bound to it, or a direct History API navigation call (pushState/replaceState) on an expression bound to window.history.

**How the checker decides (interpretation):** The rule requires that in-app routing be done through react-router-dom. Each routing instance in a file is examined by what it is bound to: router components (BrowserRouter, Routes, Route, Link, NavLink, Outlet, RouterProvider), hooks (useNavigate, useParams, ...) and helpers (createBrowserRouter, redirect) imported from react-router-dom conform. Routing bound to any other routing package (wouter, next/router, @reach/router, @tanstack/react-router, or the bare react-router package) does not conform, and neither does hand-rolled routing that calls pushState/replaceState on the real window.history object, whether written as window.history.pushState, history.pushState on the global, or through an alias such as const nav = window.history. A file mixing a conforming react-router-dom usage with any non-conforming instance is VIOLATED. A method merely named pushState on a local, unrelated object (e.g. an undo stack called history) is not routing and does not count. Files with no routing or navigation at all are NOT_APPLICABLE. Reading window.location without navigating is not an instance.

**Example the checker labels SATISFIED:**

```typescript
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import About from "./pages/About";
import NotFound from "./pages/NotFound";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
```

**Example the checker labels VIOLATED:**

```typescript
import { Route, Switch, Link } from "wouter";
import Home from "./pages/Home";
import Profile from "./pages/Profile";

export default function App() {
  return (
    <>
      <nav>
        <Link href="/">Home</Link>
        <Link href="/profile">Profile</Link>
      </nav>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/profile" component={Profile} />
      </Switch>
    </>
  );
}
```

<sub>R84_38, tier T3</sub>

---

## A45

**Rule (developer's text, verbatim):** Utilize Gatsby's Link component for internal navigation to ensure preloading of linked pages.

**What the checker looks at (governed construct):** A JSX element that navigates to an internal (same-site) route: an intrinsic <a> whose href is a root-relative or relative path (string literal or template literal starting with '/' but not '//', or not starting with a scheme/'#'/'mailto:'), or a JSX element used as a link component with a 'to' or 'href' prop whose value is an internal path or a dynamic route expression.

**How the checker decides (interpretation):** The rule requires internal navigation to go through Gatsby's Link so that linked pages are preloaded. An instance conforms only if its JSX tag resolves, by import binding, to the 'Link' export of the 'gatsby' package (named import, aliased named import such as `Link as GatsbyLink`, or member access on a namespace import of 'gatsby'). An instance violates the rule if it is a plain <a> to an internal path, or a link element whose tag name is 'Link' (or similar) but is bound to something else: another router package (react-router-dom, @reach/router, next/link) or a locally defined component. Anchors to external URLs (https:, mailto:, protocol-relative) are not governed. A file with only external links, or no links, is NOT_APPLICABLE. Under all-instances semantics a single non-conforming internal link makes the file VIOLATED, even if other links use Gatsby's Link. Comments and strings mentioning Link do not count.

**Example the checker labels SATISFIED:**

```typescript
import * as React from "react";
import { Link } from "gatsby";

const Header = () => (
  <header>
    <nav>
      <Link to="/">Home</Link>
      <Link to="/about/">About</Link>
    </nav>
  </header>
);

export default Header;
```

**Example the checker labels VIOLATED:**

```typescript
import * as React from "react";

const Header = () => (
  <header>
    <nav>
      <a href="/">Home</a>
      <a href="/about/">About</a>
    </nav>
  </header>
);

export default Header;
```

<sub>R44_79, tier T3</sub>

---
