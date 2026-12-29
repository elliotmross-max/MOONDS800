/* Prints the chain_params the module serves, for check_remote_ui.py. */
#include <stdio.h>

#include "moons800_meta.h"

int main(void)
{
    (void)DS800_UI_HIERARCHY;
    return fputs(DS800_CHAIN_PARAMS, stdout) == EOF;
}
