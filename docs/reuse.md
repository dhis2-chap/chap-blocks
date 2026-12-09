# Reuse a block

No package has been published. Add this repository to yours as a git submodule. Then put `vendor/chap-blocks/packages/*` in your pnpm workspace, or with npm or yarn 1 link the packages with `scripts/link-blocks.mjs` ([steps](../README.md#use-the-blocks-in-another-repository)). Package names and subpaths then resolve unchanged. Source exports require TypeScript/JSX and CSS Module support: Vite and the DHIS2 App Platform (`d2-app-scripts`) build them without extra configuration.

| Want | Packages | Import |
| --- | --- | --- |
| One search field | `packages/ui/src/search.tsx` alone | Your local file; only React required |
| Typed API calls | `packages/api` | `@chap-blocks/api` |
| Pure chart transformations and view-model types (no DOM) | `packages/ui`, `packages/core`, `packages/api` | `@chap-blocks/ui/utils` |
| Calendar helpers | `packages/core` | `@chap-blocks/core` |
| Charts/maps/tables/layout | `packages/ui`, `packages/core`, `packages/api` | `@chap-blocks/ui/charts`, `/maps`, `/tables`, `/layout` |
| Dataset builder, guided dataset builder, location picker | `packages/ui`, `packages/core`, `packages/api` | `@chap-blocks/ui/datasets` |
| Data hooks and notifications | `packages/runtime`, `packages/api` | `@chap-blocks/runtime` |
| Full domain screens | All five packages | `@chap-blocks/modeling/datasets`, `/evaluations`, `/models`, `/predictions`, `/jobs`, `/alerts` |

With pnpm, `pnpm install` installs the third-party dependencies the package manifests specify. With npm or yarn 1, `link-blocks.mjs` lists the ones your `package.json` must add. React and ReactDOM must resolve to one React 18 installation.

## Data with your own UI

```tsx
import { ChapProvider, useChapClient } from '@chap-blocks/runtime';
import { useQuery } from '@tanstack/react-query';

const connection = { baseUrl: '/chap-api' };

function MyDatasets() {
  const chap = useChapClient();
  const query = useQuery({
    queryKey: ['datasets'],
    queryFn: chap.datasets.getDatasetsV1CrudDatasetsGet,
  });
  if (query.isLoading) return <p>Loading…</p>;
  if (query.error instanceof Error) return <p>{query.error.message}</p>;
  return <ul>{query.data?.map(d => <li key={d.id}>{d.name}</li>)}</ul>;
}

<ChapProvider connection={connection}><MyDatasets /></ChapProvider>
```

The service methods are bound, so passing a method as `queryFn` is safe. Different providers can connect to different Chap servers without sharing tokens or cached results. Keep the connection object stable between renders.

## Visualizations without a connection

```tsx
import { UncertaintyAreaChart } from '@chap-blocks/ui/charts';

<UncertaintyAreaChart
  predictionTargetName="Cases"
  series={series}
  chartHeight={320}
/>
```

`series` is a `PredictionOrgUnitSeries`: `targetId`, `orgUnitId`, `orgUnitName`, and `points` containing a period, label and five quantiles. See the runnable examples in `apps/blocks-demo/src/sections/`. Maps receive a feature collection and forecast series as props. They render dataset boundaries on a neutral background by default. Supply `basemap={{ url: tileUrlTemplate, attribution: providerAttribution }}` to opt into your own tile provider. Each map group synchronizes independently. Neither component creates its own API connection. For Vite maps, use `chapAppConfig` from `deploy/vite-app.config.ts`, or copy its `optimizeDeps` configuration: keep the map library's relative worker assets outside prebundling while prebundling its CommonJS dependencies. Production builds copy assets automatically.

Cards, widgets and other DHIS2-styled components use CSS tokens. Mount `CssVariables` from `@dhis2/ui` in your host. `CssReset` is optional and should be controlled by the host.

## Composed feature screens

Full screens use the reference route parameters, breadcrumbs and navigation targets. Mount them inside a React Router **data router**, inside `ChapProvider`, and supply the expected routes. The exported `DatasetUpload` and `SavedDatasetPrediction` forms also use router navigation after a successful mutation. See `packages/modeling/src/App.tsx` for the route contract and `docs/features.md` for destinations.

Use data hooks and UI blocks when you want a completely different navigation structure. Feature pages are reusable compositions, not provider-free widgets.

## Extending

Add presentational UI under `packages/ui`; add server contracts through the OpenAPI generator; add a domain composition under `packages/modeling`. Keep endpoint details out of visual blocks. Do not import `apps/reference` from a package. Add a subpath export when a new independent consumer needs one.

## Integrating with an existing application

Keep the host's router, providers, build config and CSS reset. Props-only blocks need no `ChapProvider`; only runtime hooks and composed screens do. Import through the package subpaths, not `packages/*/src` paths.

If the host has its own Vite config (instead of `chapAppConfig`), add `resolve.dedupe` for `react`, `react-dom`, `@tanstack/react-query` and `highcharts`, and copy `optimizeDeps` from [the shared config](../deploy/vite-app.config.ts) if you use maps. Check a development and a production build: `tsc` does not exercise CSS, workers or browser modules.

For Node tests and schemas, import pure transformations, constants and view-model types from `@chap-blocks/ui/utils`. The root `@chap-blocks/ui` barrel also loads browser components.

```ts
import { buildPredictionSeries, monitoringSeries, OUTBREAK_PROBABILITY_OPTIONS } from '@chap-blocks/ui/utils';
```

CI jobs that install the workspace must check out submodules first (`actions/checkout` with `submodules: recursive`). Don't run `git submodule update --remote` in CI: it should build the pinned commit.
