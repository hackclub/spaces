import express from 'express';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

const join = (...parts) => `/${parts.join('/')}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');

export const toOpenApiPath = (path) => path.replace(/:(\w+)/g, '{$1}');

export const listRoutes = async () => {
  const own = new Map();
  const mounts = new Map();
  const ownOf = (target) => own.get(target) ?? own.set(target, []).get(target);

  const routerProto = Object.getPrototypeOf(Object.getPrototypeOf(express.Router()));
  const originals = new Map();

  const patch = (proto, name, record) => {
    const original = proto[name];
    originals.set([proto, name], original);
    proto[name] = function (...args) {
      record(this, args);
      return original.apply(this, args);
    };
  };

  for (const proto of [routerProto, express.application]) {
    for (const method of METHODS) {
      patch(proto, method, (target, [path, ...handlers]) => {
        const paths = [path].flat().filter((entry) => typeof entry === 'string');
        if (handlers.length) ownOf(target).push(...paths.map((entry) => ({ method, path: entry })));
      });
    }
    patch(proto, 'use', (target, args) => {
      const [first, ...rest] = args;
      const prefix = typeof first === 'string' ? first : '/';
      const children = typeof first === 'string' ? rest : args;
      for (const child of children) {
        if (typeof child === 'function' && Object.prototype.isPrototypeOf.call(routerProto, child)) {
          const list = mounts.get(target) ?? mounts.set(target, []).get(target);
          list.push({ prefix, child });
        }
      }
    });
  }

  let app;
  try {
    ({ default: app } = await import('../../src/app.js'));
  } finally {
    for (const [[proto, name], original] of originals) proto[name] = original;
  }

  const routes = [];
  const walk = (target, prefix) => {
    for (const { method, path } of own.get(target) ?? []) routes.push({ method, path: join(prefix, path) });
    for (const { prefix: childPrefix, child } of mounts.get(target) ?? []) walk(child, join(prefix, childPrefix));
  };
  walk(app, '/');

  return routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
};
