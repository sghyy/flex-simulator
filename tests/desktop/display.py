metadata = {"protocolName": "Offline display test"}
requirements = {"robotType": "Flex", "apiLevel": "2.21"}

def add_parameters(parameters):
    parameters.add_csv_file(variable_name="labels", display_name="Labels")
    parameters.add_int(variable_name="number", display_name="Page", default=2, minimum=1, maximum=8)
    parameters.add_bool(variable_name="extra", display_name="Subtitle", default=False)
    parameters.add_str(variable_name="theme", display_name="Theme", choices=[{"display_name":"Light", "value":"light"}, {"display_name":"Dark", "value":"dark"}], default="dark")
    parameters.add_float(variable_name="zoom", display_name="Zoom", default=1.5, minimum=1, maximum=3)

def run(context):
    context.params.labels.parse_as_csv()
    context.comment(f"Page {context.params.number} / {context.params.theme} / {context.params.zoom} / {context.params.extra}")
