import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { DataTable, DataTableActions, colunaAcoes, colunaIdentificacao } from "./data-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table";
import { DropdownMenuItem } from "./dropdown-menu";

describe("DataTable", () => {
  it("envolve a tabela com rolagem e cabeçalho grudado", () => {
    const { container } = render(
      <DataTable>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={colunaIdentificacao}>Nome</TableHead>
              <TableHead className={colunaAcoes}>Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className={colunaIdentificacao}>Ana</TableCell>
              <TableCell className={colunaAcoes}>
                <DataTableActions label="Ações de Ana">
                  <DropdownMenuItem>Editar</DropdownMenuItem>
                </DataTableActions>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </DataTable>,
    );

    const envelope = container.querySelector(".data-table");
    expect(envelope).toBeTruthy();
    expect(envelope?.className).toMatch(/overflow-auto/);
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ações de Ana" })).toBeInTheDocument();
  });
});
