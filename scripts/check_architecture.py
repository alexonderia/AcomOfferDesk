"""Check the established Python layer boundaries and eager import cycles."""
from __future__ import annotations

import ast
from pathlib import Path


def check(root: Path) -> list[str]:
    modules = {"app." + ".".join(path.relative_to(root).with_suffix("").parts): path
               for path in root.rglob("*.py")}
    edges = {}
    errors = []
    forbidden = {"domain": {"api", "services", "repositories", "infrastructure", "models"},
                 "repositories": {"api", "services"}, "services": {"api"}}
    for module, path in modules.items():
        tree = ast.parse(path.read_text(encoding="utf-8-sig"))
        layer = module.split(".")[1]
        targets = []
        # Eager imports define module initialization order. Local imports are still
        # checked for layer violations, but cannot form an eager import cycle.
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module and node.module.startswith("app."):
                if node.module.split(".")[1] in forbidden.get(layer, set()):
                    errors.append(f"{path}:{node.lineno}: {layer} -> {node.module}")
        for node in tree.body:
            if isinstance(node, ast.ImportFrom) and node.module in modules:
                targets.append(node.module)
            elif isinstance(node, ast.Import):
                targets.extend(alias.name for alias in node.names if alias.name in modules)
        edges[module] = targets
    visiting, visited = [], set()
    def visit(module):
        if module in visiting:
            errors.append("Import cycle: " + " -> ".join(visiting[visiting.index(module):] + [module]))
            return
        if module in visited:
            return
        visiting.append(module)
        for target in edges[module]:
            visit(target)
        visiting.pop()
        visited.add(module)
    for module in modules:
        visit(module)
    return errors


if __name__ == "__main__":
    errors = check(Path(__file__).resolve().parents[1] / "backend/app")
    print("\n".join(errors) if errors else "OK: backend layer boundaries and eager imports")
    raise SystemExit(bool(errors))
