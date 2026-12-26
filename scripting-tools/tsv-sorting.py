import csv
import sys
import argparse


def sort_tsv_by_column(input_path, column, output_path=None, numeric=True):
    """
    Sort a TSV file by the given column in ascending order.

    Args:
        input_path:  Path to input TSV file
        column:      Name of the column to sort by (e.g. 'id', 'skill_id')
        output_path: Path to output TSV file (defaults to overwriting input)
        numeric:     Try to sort numerically (default True)
    """
    if output_path is None:
        output_path = input_path

    with open(input_path, 'r', encoding='utf-8', newline='') as f:
        reader = csv.DictReader(f, delimiter='\t')
        fieldnames = reader.fieldnames
        rows = list(reader)

    if column not in fieldnames:
        raise ValueError(
            f"Column '{column}' not found. Available columns: {fieldnames}"
        )

    def sort_key(row):
        value = row.get(column)
        if value is None:
            return (2, '')
        if numeric:
            try:
                return (0, int(value))
            except (ValueError, TypeError):
                # Non-numeric values go after numeric ones, sorted as strings
                return (1, value)
        return (0, value)

    rows.sort(key=sort_key)

    with open(output_path, 'w', encoding='utf-8', newline='') as f:
        writer = csv.DictWriter(
            f, fieldnames=fieldnames, delimiter='\t',
            quoting=csv.QUOTE_MINIMAL, extrasaction='ignore'
        )
        writer.writeheader()
        writer.writerows(rows)

    print(f"Sorted {len(rows)} rows by '{column}' -> {output_path}")


def main():
    parser = argparse.ArgumentParser(
        description="Sort a TSV file by a specified column in ascending order."
    )
    parser.add_argument("input", help="Path to input TSV file")
    parser.add_argument(
        "-c", "--column", required=True,
        help="Column name to sort by (e.g. 'id', 'skill_id')"
    )
    parser.add_argument(
        "-o", "--output", default=None,
        help="Path to output TSV file (default: overwrite input)"
    )
    parser.add_argument(
        "--string", action="store_true",
        help="Sort as strings instead of numbers"
    )
    args = parser.parse_args()

    sort_tsv_by_column(
        args.input,
        args.column,
        args.output,
        numeric=not args.string,
    )


if __name__ == "__main__":
    main()