export interface DependencyViolation {
  file: string;
  line: number;
  specifier: string;
  reason: string;
}

export declare const FORBIDDEN_CORE_PACKAGES: readonly string[];

export declare function checkCoreDependencies(
  rootDir: string,
): DependencyViolation[];
